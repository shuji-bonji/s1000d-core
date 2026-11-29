/**
 * 発行の操作を、配布物（Bike Samples・XSD・既定 BREX）で確かめる。
 * 配布物は再配布できないため（DECISIONS D-03）、`S1000D_SPEC_TESTS=1` のときだけ動かす。
 * 設計: s1000d-stack の docs/design/core-release-issue.md の「作業の順」の 4。
 *
 * Bike Samples には作業中の版が 1 件も無いので、`startRevision` で作った作業中の版を発行する。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createBrexResolver } from '../csdb.js';
import { CsdbIndex } from '../csdb-index.js';
import { findSchemaDirs, verifyDataModule } from '../verify/index.js';
import { Libxml2SchemaValidator } from '../xsd-libxml2.js';
import { addReasonForUpdate } from './reason.js';
import { releaseIssue } from './release.js';
import { startRevision } from './start.js';

const enabled = process.env.S1000D_SPEC_TESTS === '1';
const specDir = resolve(process.env.S1000D_SPEC_DIR ?? '../../specs/s1000d/issue-7');

function findBikeDir(dir: string): string | undefined {
  if (!existsSync(dir)) return undefined;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const p = join(dir, e.name);
    if (/bike/i.test(e.name) && readdirSync(p).some((n) => /^DMC-.*\.XML$/i.test(n))) return p;
    const inner = findBikeDir(p);
    if (inner) return inner;
  }
  return undefined;
}

/** 2026-11-29 の実測（Issue 7 の Bike Samples） */
const BASELINE = {
  /** DMC と PMC のファイルの数 */
  objects: 110,
  /** 作業中の版を始められて、発行できた数（issueType が deleted の DMC 3 件を除く） */
  released: 107,
  /** そのうち DMC の数 */
  dataModules: 103,
};

/** 版と変更の印に関わる、機械で判定する既定 BREX のルール */
const RULES = ['BREX-S1-00030', 'BREX-S1-00032', 'BREX-S1-00033', 'BREX-S1-00036', 'BREX-S1-00038'];

const nextName = (name: string) =>
  name.replace(/_(\d{3})-00_/, (_, n: string) => `_${String(Number(n) + 1).padStart(3, '0')}-00_`);

describe.skipIf(!enabled)('releaseIssue: Bike Samples', () => {
  const bike = findBikeDir(specDir);
  const files = bike
    ? readdirSync(bike)
        .filter((n) => /^(DMC|PMC)-.*\.XML$/i.test(n))
        .sort()
        .map((n) => ({ name: n, xml: readFileSync(join(bike, n), 'utf8') }))
    : [];
  const validator = new Libxml2SchemaValidator();
  const schemaDirs = findSchemaDirs([specDir]);
  const resolver = createBrexResolver(CsdbIndex.fromDirs([specDir]));
  const verify = (xml: string, path: string) =>
    verifyDataModule(xml, { path, schema: { validator, schemaDirs }, brex: { resolver } });
  const ruleIds = (v: Awaited<ReturnType<typeof verify>>) =>
    (v.brex?.layers ?? [])
      .flatMap((l) => l.violations)
      .map((x) => x.ruleId)
      .filter((id): id is string => !!id && RULES.includes(id))
      .sort();

  afterAll(() => validator.dispose());

  it('作業中の版にした DM・PM を発行でき、発行番号が 1 つ上がる', () => {
    expect(files.length).toBe(BASELINE.objects);
    let released = 0;
    let dataModules = 0;
    for (const f of files) {
      const s = startRevision(f.xml, { issueType: 'changed' });
      if (!s.started) continue;
      const r = releaseIssue(s.xml, { issueDate: '2026-11-29', qualityAssurance: 'keep' });
      expect(r.refusals, f.name).toEqual([]);
      expect(r.released, f.name).toBe(true);
      expect(r.specIssue, f.name).toBe('7');
      expect(Number(r.issueInfo!.issueNumber), f.name).toBe(Number(s.issueInfo!.issueNumber) + 1);
      expect(r.issueInfo!.inWork, f.name).toBe('00');
      expect(r.xml, f.name).toContain('year="2026" month="11" day="29"');
      released++;
      if (/^DMC-/i.test(f.name)) {
        dataModules++;
        expect(r.fileName, f.name).toBe(nextName(f.name));
      } else {
        expect(r.fileName, f.name).toBeUndefined();
      }
      // 発行済みの版を、もう一度は発行できない
      expect(
        releaseIssue(r.xml, { issueDate: '2026-11-29', qualityAssurance: 'keep' }).refusals[0]
          ?.reason,
        f.name,
      ).toBe('not-in-work');
    }
    expect(released).toBe(BASELINE.released);
    expect(dataModules).toBe(BASELINE.dataModules);
  });

  it('発行した DM は、XSD のエラーも、版と印の BREX のルールの違反も、元の版より増えない', async () => {
    const problems: string[] = [];
    let checked = 0;
    for (const [i, f] of files.entries()) {
      if (!/^DMC-/i.test(f.name)) continue;
      // 3 通りを順に回す: changed のまま／status に理由を足す／検証していない版として発行する
      const issueType = (['changed', 'status', 'revised'] as const)[i % 3];
      const s = startRevision(f.xml, { issueType, qualityAssurance: 'unverified' });
      if (!s.started) {
        // qualityAssurance が 1 つでない DM は、変えずに始める
        if (!['no-quality-assurance', 'multiple-quality-assurance'].includes(s.refusals[0].reason))
          continue;
      }
      const started = s.started ? s : startRevision(f.xml, { issueType });
      if (!started.started) continue;
      let xml = started.xml;
      if (issueType !== 'changed') {
        const a = addReasonForUpdate(xml, {
          text: 'Editorial change.',
          updateReasonType: 'urt01',
        });
        if (!a.added) {
          problems.push(`${f.name}: addReasonForUpdate ${JSON.stringify(a.refusals[0])}`);
          continue;
        }
        xml = a.xml;
      }
      const r = releaseIssue(xml, {
        issueDate: '2026-11-29',
        qualityAssurance: i % 2 === 0 ? 'keep' : { first: 'tabtop' },
      });
      if (!r.released) {
        // 検証の状態を書き換えられない DM は、keep で発行する
        const kept = releaseIssue(xml, { issueDate: '2026-11-29', qualityAssurance: 'keep' });
        if (!kept.released) {
          problems.push(`${f.name}: release ${JSON.stringify(r.refusals[0])}`);
          continue;
        }
        Object.assign(r, kept);
      }
      const before = await verify(f.xml, f.name);
      const after = await verify(r.xml, r.fileName!);
      if ((after.status.schema.errorCount ?? 0) > (before.status.schema.errorCount ?? 0)) {
        problems.push(`${f.name}: schema ${JSON.stringify(after.schema.errors.slice(0, 2))}`);
      }
      const was = ruleIds(before);
      const added = ruleIds(after).filter((id) => !was.includes(id));
      if (added.length > 0) problems.push(`${f.name} (${issueType}): ${added.join(', ')}`);
      checked++;
    }
    expect(problems).toEqual([]);
    expect(checked).toBe(BASELINE.dataModules);
  }, 600_000);
});
