/**
 * 変更の印と更新の理由の、S1000D の版ごとの条件を、Issue 4.0・4.1・4.2 の配布物で確かめる。
 * 配布物は再配布できないため（DECISIONS D-03）、`S1000D_SPEC_TESTS=1` のときだけ動かす。
 * 配布物は `S1000D_SPEC_ROOT`（既定は `../../specs/s1000d`）の下の `issue-4.0` などから読む。
 *
 * - shuji-bonji/s1000d-stack#30: Issue 4.0〜4.2 では、`status` の版に変更の印を付けない
 * - shuji-bonji/s1000d-stack#31: Issue 4.0 では、発行番号 001 の版の `reasonForUpdate` が既定 BREX の違反になる。
 *   `knownViolations[]` が知らせる違反と、既定 BREX の照合が返す違反が、同じ決まりであることを確かめる
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createBrexResolver } from '../csdb.js';
import { CsdbIndex } from '../csdb-index.js';
import { editContent } from '../edit/edit.js';
import { findSchemaDirs, verifyDataModule } from '../verify/index.js';
import { Libxml2SchemaValidator } from '../xsd-libxml2.js';
import { addReasonForUpdate } from './reason.js';
import { startRevision } from './start.js';

const enabled = process.env.S1000D_SPEC_TESTS === '1';
const specRoot = resolve(process.env.S1000D_SPEC_ROOT ?? '../../specs/s1000d');

/** 2026-11-30 の実測。`procedures` は、手順（mainProcedure）を持ち、作業中の版を始められる DMC の数 */
const SETS = [
  { issue: '4.0', dir: 'issue-4.0', csdb: 'bike-data-set', procedures: 32 },
  { issue: '4.1', dir: 'issue-4.1', csdb: 'bike-data-set', procedures: 37 },
  { issue: '4.2', dir: 'issue-4.2', csdb: 'bike-sample-data-set', procedures: 37 },
];

const walk = (d: string, out: string[] = []): string[] => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/^DMC-.*\.xml$/i.test(n)) out.push(p);
  }
  return out;
};
const read = (path: string) => {
  const text = readFileSync(path, 'utf8');
  // BOM で始まるファイルがある（Issue 4.0 の配布物）
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
};
const marking = {
  reason: { text: 'Procedure updated.', updateReasonType: 'urt02' },
  changeMark: '1' as const,
};
const removeFirstStep = (xml: string) =>
  editContent(
    xml,
    [{ op: 'remove', at: '/dmodule/content/procedure/mainProcedure/proceduralStep[1]' }],
    { marking },
  );

const validator = new Libxml2SchemaValidator();
afterAll(() => validator.dispose());

describe.skipIf(!enabled)(
  '変更の印を持てる issueType: Issue 4.0・4.1・4.2 の Bike のサンプル',
  () => {
    for (const set of SETS) {
      it(`Issue ${set.issue}: status の版への marking は断り、changed の版には付く`, () => {
        const csdb = join(specRoot, set.dir, set.csdb);
        expect(existsSync(csdb), csdb).toBe(true);
        let procedures = 0;
        for (const path of walk(csdb)) {
          const xml = read(path);
          if (!/<mainProcedure[\s>]/.test(xml)) continue;
          const status = startRevision(xml, { issueType: 'status' });
          if (!status.started) continue;
          procedures++;
          const refused = removeFirstStep(status.xml);
          expect(refused.applied, path).toBe(false);
          expect(refused.refusals[0].reason, path).toBe('issue-type-not-markable');
          const changed = startRevision(xml, { issueType: 'changed' });
          expect(removeFirstStep(changed.xml).applied, path).toBe(true);
        }
        expect(procedures).toBe(set.procedures);
      });
    }
  },
);

describe.skipIf(!enabled)('発行番号 001 の版の reasonForUpdate: Issue 4.0 の既定 BREX', () => {
  it('knownViolations が知らせる違反を、既定 BREX の照合も 1 件だけ返す', async () => {
    const specDir = join(specRoot, 'issue-4.0');
    // 手順を持つ DM を 1 件、作業中の版にし、発行番号を 001 に書き換える（配布物に、001 で理由を持つ DM は無い）
    const source = walk(join(specDir, 'bike-data-set'))
      .map(read)
      .find((xml) => /<mainProcedure[\s>]/.test(xml))!;
    const started = startRevision(source, { issueType: 'changed' });
    expect(started.started).toBe(true);
    const inWork001 = started.xml.replace(/issueNumber="\d+"/, 'issueNumber="001"');
    const added = addReasonForUpdate(inWork001, marking.reason);
    expect(added.added).toBe(true);
    expect(added.knownViolations?.map((v) => v.code)).toEqual(['reason-for-update-on-issue-001']);

    const resolver = createBrexResolver(CsdbIndex.fromDirs([specDir]));
    const schemaDirs = findSchemaDirs([specDir]);
    const rfuViolations = async (xml: string) => {
      const v = await verifyDataModule(xml, {
        path: 'in-work.xml',
        schema: { validator, schemaDirs },
        brex: { resolver },
      });
      expect(v.status.schema.issue).toBe('4.0');
      return (v.brex?.layers ?? [])
        .flatMap((l) => l.violations)
        .filter((x) => /RFU must not be used on Issue 001/.test(JSON.stringify(x)));
    };
    // 理由を足す前は違反が無く、足した後に 1 件になる
    expect(await rfuViolations(inWork001)).toHaveLength(0);
    expect(await rfuViolations(added.xml)).toHaveLength(1);
  }, 120_000);
});
