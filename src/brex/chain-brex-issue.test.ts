/**
 * `brexDmRef` が指す発行番号と、照合に使う BREX の発行番号（shuji-bonji/s1000d-stack#37）。
 * 自作の BREX と、自作の下書きから組み立てた文書だけで動く。
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as F from '../__fixtures__/kenbaiki-drafts.js';
import { createDirectoryBrexResolver } from '../csdb.js';
import { formatDmc } from '../dmc.js';
import type { DmCode, IssueInfo } from '../types.js';
import { brexIssueNotes } from '../verify/issue-notes.js';
import { verifyDataModule } from '../verify/verify.js';
import { buildDataModule } from '../write/build.js';
import { checkAgainstBrexChain, type BrexResolver } from './chain.js';

const code = (model: string, sdc: string, sys: string, assy: string): DmCode => ({
  modelIdentCode: model,
  systemDiffCode: sdc,
  systemCode: sys,
  subSystemCode: sys === '04' ? '1' : '0',
  subSubSystemCode: '0',
  assyCode: assy,
  disassyCode: '00',
  disassyCodeVariant: 'A',
  infoCode: '022',
  infoCodeVariant: 'A',
  itemLocationCode: 'D',
});
const DEFAULT_7 = code('S1000D', 'J', '04', '0301');
const PROJECT = code('KENBAIKI', 'A', '00', '00');

const codeXml = (d: DmCode) =>
  `<dmCode modelIdentCode="${d.modelIdentCode}" systemDiffCode="${d.systemDiffCode}" systemCode="${d.systemCode}" subSystemCode="${d.subSystemCode}" subSubSystemCode="${d.subSubSystemCode}" assyCode="${d.assyCode}" disassyCode="${d.disassyCode}" disassyCodeVariant="${d.disassyCodeVariant}" infoCode="${d.infoCode}" infoCodeVariant="${d.infoCodeVariant}" itemLocationCode="${d.itemLocationCode}"/>`;
const issueXml = (i?: IssueInfo) =>
  i ? `<issueInfo issueNumber="${i.issueNumber}" inWork="${i.inWork}"/>` : '';

/**
 * 自作の最小の BREX。`forbid` を渡すと、その XPath に当たる対象を禁じるルールを持つ
 * （版ごとにルールを変えて、どの版で照合したかを違反の有無で確かめるため）
 */
function brexXml(
  self: DmCode,
  issue: IssueInfo,
  ref: { dmCode: DmCode; issueInfo?: IssueInfo },
  forbid?: string,
): string {
  const rule = forbid
    ? `<objectPath allowedObjectFlag="0">${forbid}</objectPath><objectUse>forbidden in this issue</objectUse>`
    : `<objectPath allowedObjectFlag="2">//language/@countryIsoCode</objectPath><objectUse>country</objectUse>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<dmodule xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.s1000d.org/S1000D_7/xml_schema_flat/brex.xsd">
  <identAndStatusSection>
    <dmAddress><dmIdent>${codeXml(self)}<language languageIsoCode="en" countryIsoCode="US"/>${issueXml(issue)}</dmIdent>
      <dmAddressItems><issueDate year="2026" month="12" day="02"/><dmTitle><techName>Test</techName><infoName>Business rules</infoName></dmTitle></dmAddressItems></dmAddress>
    <dmStatus issueType="new"><security securityClassification="01"/>
      <brexDmRef><dmRef><dmRefIdent>${codeXml(ref.dmCode)}${issueXml(ref.issueInfo)}</dmRefIdent></dmRef></brexDmRef>
    </dmStatus>
  </identAndStatusSection>
  <content><brex><contextRules><structureObjectRuleGroup><structureObjectRule>
    <brDecisionRef brDecisionIdentNumber="TEST-00001"/>${rule}
  </structureObjectRule></structureObjectRuleGroup></contextRules></brex></content>
</dmodule>`;
}

const I = (issueNumber: string, inWork = '00'): IssueInfo => ({ issueNumber, inWork });
const fileName = (d: DmCode, i: IssueInfo) =>
  `DMC-${formatDmc(d)}_${i.issueNumber}-${i.inWork}_EN-US.XML`;

/** Issue 7 の説明の DM。`brex` を `brexDmRef` に書く */
const docOf = (brex: { dmCode: DmCode; issueInfo?: IssueInfo }) =>
  buildDataModule(F.descriptDraft(), F.kenbaikiAllocation(), { defaultBrexRef: brex }).xml;

let dir: string;
let resolver: BrexResolver;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'brex-issue-'));
  const put = (d: DmCode, i: IssueInfo, xml: string) =>
    writeFileSync(join(dir, fileName(d, i)), xml);
  // 既定 BREX: 001-00（何も禁じない）と 002-00（dmTitle を禁じる = どの DM も違反になる）
  put(DEFAULT_7, I('001'), brexXml(DEFAULT_7, I('001'), { dmCode: DEFAULT_7 }));
  put(DEFAULT_7, I('002'), brexXml(DEFAULT_7, I('002'), { dmCode: DEFAULT_7 }, '//dmTitle'));
  // プロジェクトの BREX: 003-00 は既定 BREX の 001-00 を名指しする。003-01 は作業中の版
  put(PROJECT, I('003'), brexXml(PROJECT, I('003'), { dmCode: DEFAULT_7, issueInfo: I('001') }));
  put(PROJECT, I('003', '01'), brexXml(PROJECT, I('003', '01'), { dmCode: DEFAULT_7 }));
  resolver = createDirectoryBrexResolver([dir]);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('createBrexResolver: 参照の発行番号（#37）', () => {
  it('発行番号があれば、その版の BREX を返す', async () => {
    const b = await resolver({ dmCode: DEFAULT_7, issueInfo: I('001') });
    expect(b?.issueInfo).toEqual(I('001'));
  });
  it('発行番号は数として比べる（004 と 4 は同じ）', async () => {
    const b = await resolver({ dmCode: DEFAULT_7, issueInfo: { issueNumber: '1', inWork: '0' } });
    expect(b?.issueInfo).toEqual(I('001'));
  });
  it('発行番号が無ければ、発行番号のいちばん大きいものを返す', async () => {
    expect((await resolver({ dmCode: DEFAULT_7 }))?.issueInfo).toEqual(I('002'));
    expect((await resolver({ dmCode: PROJECT }))?.issueInfo).toEqual(I('003', '01'));
  });
  it('その版が無ければ、発行番号のいちばん大きいものを返す', async () => {
    const b = await resolver({ dmCode: DEFAULT_7, issueInfo: I('009') });
    expect(b?.issueInfo).toEqual(I('002'));
  });
  it('同じ DMC を、違う版で続けて引いても、それぞれの版を返す', async () => {
    const r = createDirectoryBrexResolver([dir]);
    expect((await r({ dmCode: DEFAULT_7 }))?.issueInfo).toEqual(I('002'));
    expect((await r({ dmCode: DEFAULT_7, issueInfo: I('001') }))?.issueInfo).toEqual(I('001'));
    expect((await r({ dmCode: DEFAULT_7 }))?.issueInfo).toEqual(I('002'));
  });
  it('置かれている版の一覧を返す', async () => {
    const issues = await resolver.availableIssues!(PROJECT);
    expect(issues).toHaveLength(2);
    expect(issues).toEqual(expect.arrayContaining([I('003'), I('003', '01')]));
  });
});

describe('checkAgainstBrexChain: brexDmRef が指す版で照合する（#37）', () => {
  it('指した版の BREX で照合し、もっと新しい版があることを selection に返す', async () => {
    const report = await checkAgainstBrexChain(
      docOf({ dmCode: DEFAULT_7, issueInfo: I('001') }),
      resolver,
    );
    expect(report.passed).toBe(true); // 002-00 なら dmTitle の違反になる
    expect(report.layers[0]!.brex.issueInfo).toEqual(I('001'));
    expect(report.layers[0]!.selection).toEqual({
      requested: I('001'),
      used: I('001'),
      newerIssue: I('002'),
    });
  });
  it('発行番号が無ければ、いちばん新しい版で照合する（これまでと同じ）', async () => {
    const report = await checkAgainstBrexChain(docOf({ dmCode: DEFAULT_7 }), resolver);
    expect(report.passed).toBe(false);
    expect(report.layers[0]!.violations.length).toBeGreaterThan(0);
    expect(report.layers[0]!.selection).toEqual({ used: I('002') });
  });
  it('指した版が無ければ、いちばん新しい版で照合し、requestedNotFound を返す', async () => {
    const report = await checkAgainstBrexChain(
      docOf({ dmCode: DEFAULT_7, issueInfo: I('009') }),
      resolver,
    );
    expect(report.unresolved).toEqual([]);
    expect(report.layers[0]!.selection).toEqual({
      requested: I('009'),
      used: I('002'),
      requestedNotFound: true,
    });
  });
  it('連鎖の 2 層目も、BREX の brexDmRef が指した版で照合する', async () => {
    const report = await checkAgainstBrexChain(
      docOf({ dmCode: PROJECT, issueInfo: I('003') }),
      resolver,
    );
    expect(report.layers.map((l) => l.brex.issueInfo)).toEqual([I('003'), I('001')]);
    expect(report.passed).toBe(true);
    expect(report.layers[0]!.selection).toEqual({
      requested: I('003'),
      used: I('003'),
      newerIssue: I('003', '01'),
    });
    expect(report.layers[1]!.selection).toEqual({
      requested: I('001'),
      used: I('001'),
      newerIssue: I('002'),
    });
  });
  it('作業中の版の BREX で照合したら、inWork を返す', async () => {
    const report = await checkAgainstBrexChain(docOf({ dmCode: PROJECT }), resolver);
    expect(report.layers[0]!.selection).toEqual({ used: I('003', '01'), inWork: true });
  });
  it('extraLayers で渡した層には selection を付けない', async () => {
    const extra = (await resolver({ dmCode: DEFAULT_7, issueInfo: I('001') }))!;
    const report = await checkAgainstBrexChain(
      docOf({ dmCode: DEFAULT_7, issueInfo: I('001') }),
      resolver,
      {
        extraLayers: [extra],
      },
    );
    expect(report.layers).toHaveLength(2);
    expect(report.layers[1]!.selection).toBeUndefined();
  });
  it('availableIssues を持たない解決器でも動く（newerIssue は付かない）', async () => {
    const plain: BrexResolver = (ref) => resolver(ref);
    const report = await checkAgainstBrexChain(
      docOf({ dmCode: DEFAULT_7, issueInfo: I('001') }),
      plain,
    );
    expect(report.layers[0]!.selection).toEqual({ requested: I('001'), used: I('001') });
  });
});

describe('verifyDataModule: brex.layerIssues と注記（#37）', () => {
  it('層ごとの発行番号を返し、新しい版があることを注記する。state は passed のまま', async () => {
    const v = await verifyDataModule(docOf({ dmCode: PROJECT, issueInfo: I('003') }), {
      brex: { resolver },
    });
    expect(v.status.brex.state).toBe('passed');
    expect(v.status.brex.layerIssues).toEqual([
      { brex: formatDmc(PROJECT), requested: '003-00', used: '003-00', newerIssue: '003-01' },
      { brex: formatDmc(DEFAULT_7), requested: '001-00', used: '001-00', newerIssue: '002-00' },
    ]);
    const notes = brexIssueNotes(v.status.brex);
    expect(notes).toHaveLength(2);
    expect(notes[0]).toContain('A newer issue (003-01)');
    expect(notes[1]).toContain('A newer issue (002-00)');
  });
  it('指した版が無いときと、作業中の版で照合したときを注記する', async () => {
    const v = await verifyDataModule(docOf({ dmCode: PROJECT, issueInfo: I('008') }), {
      brex: { resolver },
    });
    expect(v.status.brex.layerIssues![0]).toEqual({
      brex: formatDmc(PROJECT),
      requested: '008-00',
      used: '003-01',
      requestedNotFound: true,
      inWork: true,
    });
    const notes = brexIssueNotes(v.status.brex);
    expect(notes[0]).toContain('names issue 008-00');
    expect(notes[0]).toContain('Issue 003-01 was used instead');
    expect(notes[1]).toContain('in-work issue');
  });
  it('いちばん新しい発行済みの版で照合したときは、注記しない', async () => {
    const v = await verifyDataModule(docOf({ dmCode: DEFAULT_7, issueInfo: I('002') }), {
      brex: { resolver },
    });
    expect(v.status.brex.layerIssues).toEqual([
      { brex: formatDmc(DEFAULT_7), requested: '002-00', used: '002-00' },
    ]);
    expect(brexIssueNotes(v.status.brex)).toEqual([]);
  });
});
