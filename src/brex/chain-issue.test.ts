/**
 * 連鎖の中の既定 BREX の S1000D の版と、文書の版の関係（shuji-bonji/s1000d-stack#34）。
 * 自作の BREX と、自作の下書きから組み立てた文書だけで動く。
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as F from '../__fixtures__/kenbaiki-drafts.js';
import { buildComment } from '../comment/build.js';
import { CommentInputError } from '../comment/errors.js';
import { readDataModuleInfo } from '../data-module.js';
import { formatDmc } from '../dmc.js';
import type { DmCode, DmRef } from '../types.js';
import { brexIssueNotes } from '../verify/issue-notes.js';
import { verifyDataModule } from '../verify/verify.js';
import { buildDataModule } from '../write/build.js';
import { checkAgainstBrexChain, resolveBrexChain, type BrexResolver } from './chain.js';
import { readBrex } from './read.js';
import type { BrexDocument } from './types.js';

interface Code {
  model: string;
  sdc: string;
}
const dmCodeOf = ({ model, sdc }: Code): DmCode =>
  model === 'S1000D'
    ? {
        modelIdentCode: 'S1000D',
        systemDiffCode: sdc,
        systemCode: '04',
        subSystemCode: '1',
        subSubSystemCode: '0',
        assyCode: '0301',
        disassyCode: '00',
        disassyCodeVariant: 'A',
        infoCode: '022',
        infoCodeVariant: 'A',
        itemLocationCode: 'D',
      }
    : {
        modelIdentCode: model,
        systemDiffCode: sdc,
        systemCode: '00',
        subSystemCode: '0',
        subSubSystemCode: '0',
        assyCode: '00',
        disassyCode: '00',
        disassyCodeVariant: 'A',
        infoCode: '022',
        infoCodeVariant: 'A',
        itemLocationCode: 'D',
      };
const codeXml = (c: Code) => {
  const d = dmCodeOf(c);
  return `<dmCode modelIdentCode="${d.modelIdentCode}" systemDiffCode="${d.systemDiffCode}" systemCode="${d.systemCode}" subSystemCode="${d.subSystemCode}" subSubSystemCode="${d.subSubSystemCode}" assyCode="${d.assyCode}" disassyCode="${d.disassyCode}" disassyCodeVariant="${d.disassyCodeVariant}" infoCode="${d.infoCode}" infoCodeVariant="${d.infoCodeVariant}" itemLocationCode="${d.itemLocationCode}"/>`;
};

/** 自作の最小の BREX。`schemaIssue` は URL の書き方（"7"、"4-2"、"4-1-A"）。ルールは、違反を出さないものを 1 つだけ持つ */
function brexXml(self: Code, ref: Code, schemaIssue: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<dmodule xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.s1000d.org/S1000D_${schemaIssue}/xml_schema_flat/brex.xsd">
  <identAndStatusSection>
    <dmAddress><dmIdent>${codeXml(self)}<language languageIsoCode="en" countryIsoCode="US"/><issueInfo issueNumber="001" inWork="00"/></dmIdent>
      <dmAddressItems><issueDate year="2026" month="12" day="01"/><dmTitle><techName>Test</techName><infoName>Business rules</infoName></dmTitle></dmAddressItems></dmAddress>
    <dmStatus issueType="new"><security securityClassification="01"/>
      <brexDmRef><dmRef><dmRefIdent>${codeXml(ref)}</dmRefIdent></dmRef></brexDmRef>
    </dmStatus>
  </identAndStatusSection>
  <content><brex><contextRules><structureObjectRuleGroup><structureObjectRule>
    <brDecisionRef brDecisionIdentNumber="TEST-00001"/><objectPath allowedObjectFlag="2">//language/@countryIsoCode</objectPath><objectUse>country</objectUse>
  </structureObjectRule></structureObjectRuleGroup></contextRules></brex></content>
</dmodule>`;
}

const DEFAULT_7: Code = { model: 'S1000D', sdc: 'J' };
const DEFAULT_42: Code = { model: 'S1000D', sdc: 'F' };
const DEFAULT_41: Code = { model: 'S1000D', sdc: 'E' };
const PROJECT: Code = { model: 'KENBAIKI', sdc: 'A' };
const SELF_MADE: Code = { model: 'KBWORKS', sdc: 'A' };

function resolverOf(...xmls: string[]): BrexResolver {
  const map = new Map<string, BrexDocument>();
  for (const xml of xmls) {
    const r = readBrex(xml);
    if (!r.ok) throw new Error(r.error);
    map.set(formatDmc(r.value.dmCode), r.value);
  }
  return (ref: DmRef) => map.get(formatDmc(ref.dmCode));
}

/** `issue` の版で、`brex` を参照する説明の DM を組み立てる */
const docOf = (issue: string, brex: Code) =>
  buildDataModule(F.descriptDraft(), F.kenbaikiAllocation(), {
    issue,
    defaultBrexRef: { dmCode: dmCodeOf(brex) },
  }).xml;

describe('readBrex: BREX 自身の S1000D の版', () => {
  it('xsi:noNamespaceSchemaLocation の版を specIssue に入れる', () => {
    const r = readBrex(brexXml(DEFAULT_41, DEFAULT_41, '4-1-A'));
    expect(r.ok && r.value.specIssue).toBe('4.1.A');
  });
});

describe('連鎖の中の既定 BREX の版が、文書の版と違うとき（#34）', () => {
  it('文書が別の版の既定 BREX を名指ししていれば、その層に照合せず、issueMismatch を返す', async () => {
    const resolve = resolverOf(brexXml(DEFAULT_7, DEFAULT_7, '7'));
    const report = await checkAgainstBrexChain(docOf('4.2', DEFAULT_7), resolve);
    expect(report.layers).toEqual([]);
    expect(report.unresolved).toEqual([]);
    expect(report.passed).toBe(false);
    expect(report.defaultBrexReached).toBe(false);
    expect(report.issueMismatch).toMatchObject({ documentIssue: '4.2', brexIssue: '7' });
    expect(formatDmc(report.issueMismatch!.dmCode)).toBe('S1000D-J-04-10-0301-00A-022A-D');
  });

  it('verifyDataModule は incomplete にし、足りない版を brex.missingIssue に返す', async () => {
    const resolver = resolverOf(brexXml(DEFAULT_7, DEFAULT_7, '7'));
    const v = await verifyDataModule(docOf('4.2', DEFAULT_7), { brex: { resolver } });
    expect(v.status.brex).toMatchObject({
      state: 'incomplete',
      layers: 0,
      violationCount: 0,
      unresolved: [],
      defaultBrexReached: false,
      missingIssue: { needed: '4.2', found: ['7'] },
      mismatchedDefaultBrex: 'S1000D-J-04-10-0301-00A-022A-D',
    });
    expect(v.status.brex.reason).toMatch(/^issue-mismatch: /);
    const notes = brexIssueNotes(v.status.brex);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('the default BREX layer was NOT checked');
    expect(notes[0]).toContain('Issue 4.2');
    expect(notes[0]).toContain('S1000D-J-04-10-0301-00A-022A-D');
  });

  it('プロジェクトの BREX が別の版の既定 BREX を指していれば、プロジェクトの層だけに照合する', async () => {
    const resolver = resolverOf(
      brexXml(PROJECT, DEFAULT_7, '7'),
      brexXml(DEFAULT_7, DEFAULT_7, '7'),
    );
    const v = await verifyDataModule(docOf('4.2', PROJECT), { brex: { resolver } });
    expect(v.brex?.layers.map((l) => formatDmc(l.brex.dmCode))).toEqual([
      'KENBAIKI-A-00-00-00-00A-022A-D',
    ]);
    expect(v.status.brex.state).toBe('incomplete');
    expect(v.status.brex.layers).toBe(1);
    expect(v.status.brex.missingIssue).toEqual({ needed: '4.2', found: ['7'] });
  });

  it('版が同じなら照合する。パッチを外した元の版で比べる（4.1 の文書と、4.1.A を宣言する既定 BREX）', async () => {
    const same = await verifyDataModule(docOf('7', DEFAULT_7), {
      brex: { resolver: resolverOf(brexXml(DEFAULT_7, DEFAULT_7, '7')) },
    });
    expect(same.status.brex).toMatchObject({
      state: 'passed',
      layers: 1,
      defaultBrexReached: true,
    });
    expect(same.status.brex.missingIssue).toBeUndefined();
    expect(brexIssueNotes(same.status.brex)).toEqual([]);
    for (const issue of ['4.1', '4.1.A']) {
      const patch = await verifyDataModule(docOf(issue, DEFAULT_41), {
        brex: { resolver: resolverOf(brexXml(DEFAULT_41, DEFAULT_41, '4-1-A')) },
      });
      expect(patch.status.brex).toMatchObject({ state: 'passed', layers: 1 });
      expect(patch.status.brex.missingIssue).toBeUndefined();
    }
  });

  it('プロジェクトの BREX のスキーマの版が文書と違っても、照合する（版を比べるのは既定 BREX だけ）', async () => {
    // Issue 4.2 の文書 → Issue 7 のスキーマで書かれたプロジェクトの BREX → Issue 4.2 の既定 BREX
    const resolver = resolverOf(
      brexXml(PROJECT, DEFAULT_42, '7'),
      brexXml(DEFAULT_42, DEFAULT_42, '4-2'),
    );
    const v = await verifyDataModule(docOf('4.2', PROJECT), { brex: { resolver } });
    expect(v.status.brex).toMatchObject({ state: 'passed', layers: 2, defaultBrexReached: true });
    expect(brexIssueNotes(v.status.brex)).toEqual([]);
  });

  it('extraLayers で名指しした層は、版を比べずに照合する', async () => {
    const other = readBrex(brexXml(DEFAULT_7, DEFAULT_7, '7'));
    if (!other.ok) throw new Error(other.error);
    const report = await checkAgainstBrexChain(
      docOf('4.2', DEFAULT_42),
      resolverOf(brexXml(DEFAULT_42, DEFAULT_42, '4-2')),
      { extraLayers: [other.value] },
    );
    expect(report.layers).toHaveLength(2);
    expect(report.issueMismatch).toBeUndefined();
  });

  it('resolveBrexChain は、documentIssue を渡さなければ版を比べない', async () => {
    const resolve = resolverOf(brexXml(DEFAULT_7, DEFAULT_7, '7'));
    const first = { dmCode: dmCodeOf(DEFAULT_7) };
    expect((await resolveBrexChain(first, resolve)).layers).toHaveLength(1);
    const checked = await resolveBrexChain(first, resolve, { documentIssue: '4.2' });
    expect(checked.layers).toHaveLength(0);
    expect(checked.issueMismatch?.brexIssue).toBe('7');
  });
});

describe('連鎖が既定 BREX に届かないとき（#34）', () => {
  it('照合は行い、passed のまま、defaultBrexReached を false にして注記を返す', async () => {
    // 文書 → プロジェクトの BREX → 自分自身を参照する自作の BREX
    const resolver = resolverOf(
      brexXml(PROJECT, SELF_MADE, '7'),
      brexXml(SELF_MADE, SELF_MADE, '7'),
    );
    const v = await verifyDataModule(docOf('4.2', PROJECT), { brex: { resolver } });
    expect(v.status.brex).toMatchObject({ state: 'passed', layers: 2, defaultBrexReached: false });
    expect(v.status.brex.missingIssue).toBeUndefined();
    const notes = brexIssueNotes(v.status.brex);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('does not reach an S1000D default BREX');
  });

  it('見つからない BREX があるときは、その知らせで足りるので、この注記は書かない', async () => {
    const resolver = resolverOf(brexXml(PROJECT, SELF_MADE, '7'));
    const v = await verifyDataModule(docOf('4.2', PROJECT), { brex: { resolver } });
    expect(v.status.brex.state).toBe('incomplete');
    expect(v.status.brex.unresolved).toEqual(['KBWORKS-A-00-00-00-00A-022A-D']);
    expect(brexIssueNotes(v.status.brex)).toEqual([]);
  });
});

describe('新しく作る文書の brexDmRef（#34）', () => {
  let spec: string;
  beforeAll(() => {
    spec = mkdtempSync(join(tmpdir(), 's1000d-core-brex-issue-'));
    // 版の違う配布物を並べて置いた形。名前の順では Issue 4.2 の既定 BREX が先に見つかる
    for (const [dir, code, issue] of [
      ['issue-4.2', DEFAULT_42, '4-2'],
      ['issue-7', DEFAULT_7, '7'],
    ] as const) {
      mkdirSync(join(spec, dir));
      writeFileSync(
        join(spec, dir, `DMC-${formatDmc(dmCodeOf(code))}_001-00_EN-US.XML`),
        brexXml(code, code, issue),
      );
    }
  });
  afterAll(() => rmSync(spec, { recursive: true, force: true }));
  const brexOf = (xml: string) => {
    const ref = readDataModuleInfo(xml).identAndStatus?.brexDmRef;
    return ref ? formatDmc(ref.dmCode) : undefined;
  };

  it('buildDataModule は、作る版の既定 BREX を brexDmRef に書く', () => {
    const build = (issue?: string) =>
      buildDataModule(F.descriptDraft(), F.kenbaikiAllocation(), { specDirs: [spec], issue });
    expect(brexOf(build().xml)).toBe('S1000D-J-04-10-0301-00A-022A-D');
    expect(brexOf(build('7').xml)).toBe('S1000D-J-04-10-0301-00A-022A-D');
    expect(brexOf(build('4.2').xml)).toBe('S1000D-F-04-10-0301-00A-022A-D');
    expect(build('4.2').notes.join('\n')).toContain(
      'the default BREX of S1000D Issue 4.2 found at',
    );
  });

  it('作る版の既定 BREX が無ければ、別の版のものを代わりにせず、brexDmRef を省いて notes に書く', () => {
    const r = buildDataModule(F.descriptDraft(), F.kenbaikiAllocation(), {
      specDirs: [spec],
      issue: '4.1',
    });
    expect(brexOf(r.xml)).toBeUndefined();
    const notes = r.notes.join('\n');
    expect(notes).toContain('the default BREX of S1000D Issue 4.1 was not found');
    expect(notes).toContain('a default BREX of Issue 4.2, 7 is present');
  });

  it('buildComment も、作る版の既定 BREX を使い、無ければ入力の誤りにする', () => {
    const input = {
      refs: [],
      commentType: 'q' as const,
      commentPriorityCode: 'cp01',
      title: 'T',
      paragraphs: ['P'],
      originator: { enterpriseName: 'E', address: { city: 'Tokyo', country: 'Japan' } },
      senderIdent: 'K0001',
      modelIdentCode: 'KENBAIKI',
      securityClassification: '01',
      language: { languageIsoCode: 'ja', countryIsoCode: 'JP' },
      issueDate: '2026-12-01',
      yearOfDataIssue: 2026,
    };
    const ref = (xml: string) => /<brexDmRef>[\s\S]*?systemDiffCode="([^"]*)"/.exec(xml)?.[1];
    expect(ref(buildComment(input, { specDirs: [spec] }).xml)).toBe('J');
    expect(ref(buildComment(input, { specDirs: [spec], issue: '4.2' }).xml)).toBe('F');
    expect(() => buildComment(input, { specDirs: [spec], issue: '4.1' })).toThrowError(
      CommentInputError,
    );
  });
});
