/**
 * DM・PM・comment 以外の状態部（dmlStatus・ddnStatus・updateStatus・imfStatus・scormContentPackageStatus）の
 * brexDmRef を読んで連鎖をたどること、brexDmRef が無いときの区分（noBrexDmRef）と、照合した層が 0 のときの
 * passed を確かめる（shuji-bonji/s1000d-stack#39）。文書はすべて自作の最小のもの。
 */
import { describe, expect, it } from 'vitest';
import { readBrexDmRefOf } from '../data-module.js';
import { formatDmc } from '../dmc.js';
import type { DmRef } from '../types.js';
import { noBrexDmRefReason, verifyDataModule } from '../verify/verify.js';
import { defaultXmlEngine } from '../xml/index.js';
import { checkAgainstBrexChain, checkAgainstBrexLayers } from './index.js';
import { readBrex } from './read.js';

const base = (issue: string) => `http://www.s1000d.org/S1000D_${issue}/xml_schema_flat/`;
const BREX_CODE = `<dmCode modelIdentCode="TESTPRJ" systemDiffCode="A" systemCode="00" subSystemCode="0" subSubSystemCode="0" assyCode="00" disassyCode="00" disassyCodeVariant="A" infoCode="022" infoCodeVariant="A" itemLocationCode="D"/>`;
const BREX_REF = `<brexDmRef><dmRef><dmRefIdent>${BREX_CODE}</dmRefIdent></dmRef></brexDmRef>`;

/** 自作の BREX（自分自身を参照する）。icnmetadata.xsd と dml.xsd の文脈に、必ず違反になるルールを 1 つずつ持つ */
const MINI_BREX = `<?xml version="1.0" encoding="UTF-8"?>
<dmodule xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="${base('7')}brex.xsd">
  <identAndStatusSection>
    <dmAddress><dmIdent>${BREX_CODE}<language languageIsoCode="en" countryIsoCode="US"/><issueInfo issueNumber="001" inWork="00"/></dmIdent>
      <dmAddressItems><issueDate year="2026" month="12" day="03"/><dmTitle><techName>Test</techName><infoName>Business rules</infoName></dmTitle></dmAddressItems></dmAddress>
    <dmStatus issueType="new"><security securityClassification="01"/>${BREX_REF}</dmStatus>
  </identAndStatusSection>
  <content><brex>
    <contextRules rulesContext="${base('7')}icnmetadata.xsd"><structureObjectRuleGroup><structureObjectRule>
      <brDecisionRef brDecisionIdentNumber="IMF-001"/><objectPath allowedObjectFlag="0">//imfContent</objectPath><objectUse>imf only</objectUse>
    </structureObjectRule></structureObjectRuleGroup></contextRules>
    <contextRules rulesContext="${base('7')}dml.xsd"><structureObjectRuleGroup><structureObjectRule>
      <brDecisionRef brDecisionIdentNumber="DML-001"/><objectPath allowedObjectFlag="0">//dmlContent</objectPath><objectUse>dml only</objectUse>
    </structureObjectRule></structureObjectRuleGroup></contextRules>
  </brex></content>
</dmodule>`;
const parsed = readBrex(MINI_BREX);
if (!parsed.ok) throw new Error('fixture: BREX');
const brex = parsed.value;
const resolver = (ref: DmRef) =>
  formatDmc(ref.dmCode) === formatDmc(brex.dmCode) ? brex : undefined;

const doc = (
  root: string,
  xsd: string,
  section: string,
  status: string,
  content: string,
  withRef: boolean,
  issue = '7',
) => `<?xml version="1.0" encoding="UTF-8"?>
<${root} xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="${base(issue)}${xsd}.xsd">
  <${section}><${status}><security securityClassification="01"/>${withRef ? BREX_REF : ''}</${status}></${section}>
  ${content}
</${root}>`;

const DOCS = {
  dml: (r: boolean) => doc('dml', 'dml', 'identAndStatusSection', 'dmlStatus', '<dmlContent/>', r),
  ddn: (r: boolean) => doc('ddn', 'ddn', 'identAndStatusSection', 'ddnStatus', '<ddnContent/>', r),
  upf: (r: boolean) =>
    doc('dataUpdateFile', 'update', 'updateIdentAndStatusSection', 'updateStatus', '', r),
  imf: (r: boolean) =>
    doc(
      'icnMetadataFile',
      'icnmetadata',
      'imfIdentAndStatusSection',
      'imfStatus',
      '<imfContent/>',
      r,
    ),
  scorm: (r: boolean) =>
    doc(
      'scormContentPackage',
      'scormcontentpackage',
      'identAndStatusSection',
      'scormContentPackageStatus',
      '',
      r,
    ),
};

describe('DM・PM・comment 以外の状態部の brexDmRef（#39）', () => {
  it('dml・ddn・UPF・IMF・scormContentPackage の状態部から brexDmRef を読む', () => {
    for (const [name, make] of Object.entries(DOCS)) {
      const ref = readBrexDmRefOf(defaultXmlEngine.parse(make(true)).document);
      expect(ref && formatDmc(ref.dmCode), name).toBe(formatDmc(brex.dmCode));
      expect(readBrexDmRefOf(defaultXmlEngine.parse(make(false)).document), name).toBeUndefined();
    }
  });

  it('brexDmRef を持つ IMF・DML は、連鎖をたどって、そのスキーマの文脈のルールに照合する', async () => {
    const imf = await checkAgainstBrexChain(DOCS.imf(true), resolver);
    expect(imf.layers).toHaveLength(1);
    expect(imf.layers[0]!.violations.map((v) => v.ruleId)).toEqual(['IMF-001']);
    expect(imf.passed).toBe(false);
    expect(imf.noBrexDmRef).toBeUndefined();
    const dml = await checkAgainstBrexChain(DOCS.dml(true), resolver);
    expect(dml.layers[0]!.violations.map((v) => v.ruleId)).toEqual(['DML-001']);
    // ほかのスキーマの文脈のルールは当たらない
    const ddn = await checkAgainstBrexChain(DOCS.ddn(true), resolver);
    expect(ddn.layers).toHaveLength(1);
    expect(ddn.layers[0]!.violations).toEqual([]);
    expect(ddn.passed).toBe(true);
  });

  it('brexDmRef の無い IMF は optional。照合した層が無いので passed は false', async () => {
    const r = await checkAgainstBrexChain(DOCS.imf(false), resolver);
    expect(r.layers).toEqual([]);
    expect(r.unresolved).toEqual([]);
    expect(r.noBrexDmRef).toBe('optional');
    expect(r.passed).toBe(false);
  });

  it('brexDmRef の無い文書の区分: Issue 4.0 系の DM 以外は not-in-schema、それ以外は missing', async () => {
    const ddn40 = doc('ddn', 'ddn', 'identAndStatusSection', 'ddnStatus', '', false, '4-0');
    expect((await checkAgainstBrexChain(ddn40, resolver)).noBrexDmRef).toBe('not-in-schema');
    const ddn402 = doc('ddn', 'ddn', 'identAndStatusSection', 'ddnStatus', '', false, '4-0-2');
    expect((await checkAgainstBrexChain(ddn402, resolver)).noBrexDmRef).toBe('not-in-schema');
    const dm40 = doc('dmodule', 'descript', 'identAndStatusSection', 'dmStatus', '', false, '4-0');
    expect((await checkAgainstBrexChain(dm40, resolver)).noBrexDmRef).toBe('missing');
    expect((await checkAgainstBrexChain(DOCS.ddn(false), resolver)).noBrexDmRef).toBe('missing');
    const ddn41 = doc('ddn', 'ddn', 'identAndStatusSection', 'ddnStatus', '', false, '4-1');
    expect((await checkAgainstBrexChain(ddn41, resolver)).noBrexDmRef).toBe('missing');
  });

  it('層を名指しすれば、brexDmRef の無い IMF にも照合する。層を 1 つも渡さなければ passed は false', async () => {
    const named = await checkAgainstBrexChain(DOCS.imf(false), resolver, { extraLayers: [brex] });
    expect(named.layers[0]!.violations.map((v) => v.ruleId)).toEqual(['IMF-001']);
    expect(checkAgainstBrexLayers(DOCS.ddn(false), [brex]).passed).toBe(true);
    expect(checkAgainstBrexLayers(DOCS.ddn(false), []).passed).toBe(false);
  });

  it('verifyDataModule: brexDmRef を持つ IMF は violations、持たない IMF は not-run で、省略が誤りでないと分かる理由', async () => {
    const opts = { brex: { resolver }, now: () => new Date(2026, 11, 3) };
    const withRef = await verifyDataModule(DOCS.imf(true), opts);
    expect(withRef.status.brex).toMatchObject({
      state: 'violations',
      layers: 1,
      violationCount: 1,
    });
    const without = await verifyDataModule(DOCS.imf(false), opts);
    expect(without.status.brex).toMatchObject({
      state: 'not-run',
      layers: 0,
      noBrexDmRef: 'optional',
    });
    expect(without.status.brex.reason).toContain('lets an IMF omit brexDmRef');
    expect(without.status.brex.reason).toContain('no brexDmRef in the document');
    // brexDmRef が必須の文書では、これまでと同じ文
    const ddn = await verifyDataModule(DOCS.ddn(false), opts);
    expect(ddn.status.brex).toMatchObject({ state: 'not-run', noBrexDmRef: 'missing' });
    expect(ddn.status.brex.reason).toBe('no brexDmRef in the document and no BREX layer was given');
    expect(noBrexDmRefReason('not-in-schema')).toContain('only data modules have a brexDmRef');
  });
});
