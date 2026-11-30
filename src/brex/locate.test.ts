import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseDmc } from '../dmc.js';
import {
  BrexLocateError,
  findDefaultBrex,
  findDefaultBrexes,
  isDefaultBrexDmc,
  locateBrex,
} from './locate.js';

const fx = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../__fixtures__/${name}`, import.meta.url)), 'utf8');

/**
 * 自作の「既定 BREX の形をした」最小の BREX。配布物の既定 BREX の内容は含まない。
 * `self` が真なら brexDmRef は自分自身を指す（既定 BREX の性質）。
 */
function brexLike(
  systemDiffCode: string,
  refSystemDiffCode: string,
  issue: { issueNumber: string; inWork: string } = { issueNumber: '001', inWork: '00' },
  /** この BREX が宣言する S1000D の版（URL の書き方: "7"、"4-2"、"4-1-A"）。null なら、版の読めない URL にする */
  schemaIssue: string | null = '7',
): string {
  const code = (sdc: string) =>
    `<dmCode modelIdentCode="S1000D" systemDiffCode="${sdc}" systemCode="04" subSystemCode="1" subSubSystemCode="0" assyCode="0301" disassyCode="00" disassyCodeVariant="A" infoCode="022" infoCodeVariant="A" itemLocationCode="D"/>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<dmodule xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="${schemaIssue === null ? 'brex.xsd' : `http://www.s1000d.org/S1000D_${schemaIssue}/xml_schema_flat/brex.xsd`}">
  <identAndStatusSection>
    <dmAddress><dmIdent>${code(systemDiffCode)}<language languageIsoCode="en" countryIsoCode="US"/><issueInfo issueNumber="${issue.issueNumber}" inWork="${issue.inWork}"/></dmIdent>
      <dmAddressItems><issueDate year="2026" month="10" day="24"/><dmTitle><techName>Test</techName><infoName>Business rules</infoName></dmTitle></dmAddressItems></dmAddress>
    <dmStatus issueType="new"><security securityClassification="01"/>
      <responsiblePartnerCompany enterpriseCode="T0001"/><originator enterpriseCode="T0001"/>
      <applic><displayText><simplePara>All</simplePara></displayText></applic>
      <brexDmRef><dmRef><dmRefIdent>${code(refSystemDiffCode)}</dmRefIdent></dmRef></brexDmRef>
      <qualityAssurance><unverified/></qualityAssurance></dmStatus>
  </identAndStatusSection>
  <content><brex><contextRules><structureObjectRuleGroup><structureObjectRule>
    <brDecisionRef brDecisionIdentNumber="TEST-00001"/><objectPath allowedObjectFlag="2">//language/@countryIsoCode</objectPath><objectUse>country</objectUse>
  </structureObjectRule></structureObjectRuleGroup></contextRules></brex></content>
</dmodule>`;
}

const defaultName = (sdc: string, issue = '001-00') =>
  `DMC-S1000D-${sdc}-04-10-0301-00A-022A-D_${issue}_EN-US.XML`;

let root: string;
let good: string; // 中身の DMC がファイル名と一致し、自分自身を参照する
let decoy: string; // ファイル名は Z だが中身は X（データ辞書の見本と同じ食い違い）
let onlyDecoy: string;
let csdb: string; // 自作フィクスチャを DMC 名で置いた CSDB
let patched: string; // 同じ DMC の既定 BREX が、版を変えて 3 つある（配布物のパッチと同じ形）
let twoIssues: string; // DMC の違う既定 BREX が 2 つある（版の違う配布物を並べて置いた形）
let byIssue: string; // S1000D の版の違う既定 BREX が 5 つある（Issue 4.0 のパッチ 2 つ・4.1・4.2・7 を並べて置いた形）
let noIssue: string; // 版を読めない既定 BREX だけがある

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 's1000d-core-locate-'));
  good = join(root, 'good');
  decoy = join(root, 'decoy');
  onlyDecoy = join(root, 'only-decoy');
  csdb = join(root, 'csdb');
  patched = join(root, 'patched');
  twoIssues = join(root, 'two-issues');
  byIssue = join(root, 'by-issue');
  noIssue = join(root, 'no-issue');
  for (const d of [good, decoy, onlyDecoy, csdb, patched, twoIssues, byIssue, noIssue])
    mkdirSync(d);
  // フォルダーの名前の順（見つかる順）は 4.0.1 → 4.0.2 → 4.1 → 4.2 → 7。Issue 4.1 は、元の 009 と、パッチの 013 を持つ
  const one = { issueNumber: '001', inWork: '00' };
  const put = (dir: string, sdc: string, issue: typeof one, schemaIssue: string | null) => {
    mkdirSync(join(byIssue, dir), { recursive: true });
    writeFileSync(
      join(byIssue, dir, defaultName(sdc, `${issue.issueNumber}-${issue.inWork}`)),
      brexLike(sdc, sdc, issue, schemaIssue),
    );
  };
  put('issue-4.0-patch-1', 'A', { issueNumber: '005', inWork: '00' }, '4-0-1');
  put('issue-4.0-patch-2', 'D', { issueNumber: '006', inWork: '00' }, '4-0-2');
  put('issue-4.1', 'E', { issueNumber: '009', inWork: '00' }, '4-1');
  put('issue-4.1-patch', 'E', { issueNumber: '013', inWork: '00' }, '4-1-A');
  put('issue-4.2', 'F', one, '4-2');
  put('issue-7', 'J', one, '7');
  writeFileSync(join(noIssue, defaultName('Q')), brexLike('Q', 'Q', one, null));
  // 置く順（ファイル名の順）と版の大小が逆になるよう、パッチの側を先に並ぶフォルダーに入れる
  mkdirSync(join(patched, 'a-original'));
  mkdirSync(join(patched, 'b-patch'));
  mkdirSync(join(patched, 'c-inwork'));
  writeFileSync(join(patched, 'a-original', defaultName('F')), brexLike('F', 'F'));
  writeFileSync(
    join(patched, 'b-patch', defaultName('F', '002-00')),
    brexLike('F', 'F', { issueNumber: '002', inWork: '00' }),
  );
  writeFileSync(
    join(patched, 'c-inwork', defaultName('F', '001-01')),
    brexLike('F', 'F', { issueNumber: '001', inWork: '01' }),
  );
  mkdirSync(join(twoIssues, 'a'));
  mkdirSync(join(twoIssues, 'b'));
  writeFileSync(join(twoIssues, 'a', defaultName('F')), brexLike('F', 'F'));
  writeFileSync(
    join(twoIssues, 'b', defaultName('J', '003-00')),
    brexLike('J', 'J', { issueNumber: '003', inWork: '00' }),
  );
  writeFileSync(join(good, defaultName('Z')), brexLike('Z', 'Z'));
  writeFileSync(join(decoy, defaultName('Z')), brexLike('X', 'Z'));
  // decoy を含むフォルダー群でも good が選ばれることを確かめるため、両方を 1 つの親に置く
  writeFileSync(join(onlyDecoy, defaultName('Z')), brexLike('X', 'Z'));
  writeFileSync(
    join(csdb, 'DMC-KENBAIKI-A-00-00-00-00A-022A-D_002-00_JA-JP.XML'),
    fx('kenbaiki-brex.xml'),
  );
  writeFileSync(
    join(csdb, 'DMC-KBWORKS-A-00-00-00-00A-022A-D_003-00_JA-JP.XML'),
    fx('kenbaiki-base-brex.xml'),
  );
  writeFileSync(join(csdb, 'not-brex.xml'), fx('kenbaiki-descript.xml'));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('isDefaultBrexDmc', () => {
  it('システム差異コードが何であっても既定 BREX の DMC と判定する', () => {
    for (const sdc of ['I', 'J', 'X', 'ZZ']) {
      const dmc = parseDmc(`S1000D-${sdc}-04-10-0301-00A-022A-D`);
      expect(dmc.ok && isDefaultBrexDmc(dmc.value)).toBe(true);
    }
  });
  it('他の BREX や情報コードの違うものは判定しない', () => {
    const other = parseDmc('KENBAIKI-A-00-00-00-00A-022A-D');
    const brdoc = parseDmc('S1000D-J-04-10-0100-00A-024A-D');
    expect(other.ok && isDefaultBrexDmc(other.value)).toBe(false);
    expect(brdoc.ok && isDefaultBrexDmc(brdoc.value)).toBe(false);
  });
});

describe('findDefaultBrex', () => {
  it('中身の DMC がファイル名と一致し自分自身を参照するものを優先する', () => {
    const found = findDefaultBrex([decoy, good]);
    expect(found?.path).toBe(join(good, defaultName('Z')));
    expect(found?.brex.dmCode.systemDiffCode).toBe('Z');
  });
  it('一致するものが無ければ最初に読めたものを返す', () => {
    const found = findDefaultBrex([onlyDecoy]);
    expect(found?.path).toBe(join(onlyDecoy, defaultName('Z')));
    expect(found?.brex.dmCode.systemDiffCode).toBe('X');
  });
  it('同じ DMC の既定 BREX が版を変えて複数あれば、発行番号のいちばん大きいものを返す', () => {
    const found = findDefaultBrex([patched]);
    expect(found?.path).toBe(join(patched, 'b-patch', defaultName('F', '002-00')));
    expect(found?.brex.issueInfo).toEqual({ issueNumber: '002', inWork: '00' });
  });
  it('DMC の違う既定 BREX の間では版を比べず、先に見つかった DMC のものを返す', () => {
    const found = findDefaultBrex([join(twoIssues, 'a'), join(twoIssues, 'b')]);
    expect(found?.brex.dmCode.systemDiffCode).toBe('F');
  });
  it('issue を渡すと、その S1000D の版の既定 BREX を返す（版の違う配布物を並べて置いても、先に見つかったものにしない）', () => {
    const sdc = (issue: string) =>
      findDefaultBrex([byIssue], undefined, { issue })?.brex.dmCode.systemDiffCode;
    expect(sdc('7')).toBe('J');
    expect(sdc('4.2')).toBe('F');
    // issue を渡さなければ、これまでと同じく、先に見つかった DMC のもの
    expect(findDefaultBrex([byIssue])?.brex.dmCode.systemDiffCode).toBe('A');
  });
  it('版は、パッチを外した元の版で比べる。同じ DMC の中では、発行番号のいちばん大きいものを返す', () => {
    const get = (issue: string) => findDefaultBrex([byIssue], undefined, { issue })?.brex;
    // Issue 4.1 の最新の既定 BREX は S1000D_4-1-A を宣言する。4.1 の文書にも 4.1.A の文書にも、これを返す
    for (const issue of ['4.1', '4.1.A']) {
      expect(get(issue)?.dmCode.systemDiffCode).toBe('E');
      expect(get(issue)?.issueInfo?.issueNumber).toBe('013');
      expect(get(issue)?.specIssue).toBe('4.1.A');
    }
    // S1000D_4-0 を宣言する既定 BREX は無い。4.0 の文書には、元の版が同じもののうち先に見つかった DMC を返す
    expect(get('4.0')?.dmCode.systemDiffCode).toBe('A');
    // 文書と同じ版を宣言したものがあれば、その DMC を返す
    expect(get('4.0.1')?.dmCode.systemDiffCode).toBe('A');
    expect(get('4.0.2')?.dmCode.systemDiffCode).toBe('D');
  });
  it('版の違う既定 BREX しか無ければ undefined。版を読めない既定 BREX は、版の合うものが無いときだけ返す', () => {
    expect(findDefaultBrex([byIssue], undefined, { issue: '6' })).toBeUndefined();
    expect(
      findDefaultBrex([join(byIssue, 'issue-7')], undefined, { issue: '4.2' }),
    ).toBeUndefined();
    expect(
      findDefaultBrex([noIssue], undefined, { issue: '4.2' })?.brex.dmCode.systemDiffCode,
    ).toBe('Q');
    expect(
      findDefaultBrex([noIssue, byIssue], undefined, { issue: '4.2' })?.brex.dmCode.systemDiffCode,
    ).toBe('F');
    expect(
      findDefaultBrex([noIssue, join(byIssue, 'issue-7')], undefined, { issue: '4.2' })?.brex.dmCode
        .systemDiffCode,
    ).toBe('Q');
  });
  it('findDefaultBrexes は、見つかった既定 BREX をすべて、宣言する版と一緒に返す', () => {
    expect(findDefaultBrexes([byIssue]).map((f) => f.brex.specIssue)).toEqual([
      '4.0.1',
      '4.0.2',
      '4.1',
      '4.1.A',
      '4.2',
      '7',
    ]);
    expect(findDefaultBrexes([noIssue])[0]?.brex.specIssue).toBeUndefined();
  });
  it('無いフォルダーや既定 BREX の無いフォルダーでは undefined', () => {
    expect(findDefaultBrex([csdb])).toBeUndefined();
    expect(findDefaultBrex([join(root, 'missing')])).toBeUndefined();
    expect(findDefaultBrex([])).toBeUndefined();
  });
});

describe('locateBrex', () => {
  it('省略なら既定 BREX（source: default）', async () => {
    const located = await locateBrex(undefined, { dirs: [csdb, good] });
    expect(located.source).toBe('default');
    expect(located.path).toBe(join(good, defaultName('Z')));
  });
  it('ファイルのパス（source: file）', async () => {
    const p = join(csdb, 'DMC-KENBAIKI-A-00-00-00-00A-022A-D_002-00_JA-JP.XML');
    const located = await locateBrex(p, { dirs: [] });
    expect(located.source).toBe('file');
    expect(located.brex.dmCode.modelIdentCode).toBe('KENBAIKI');
  });
  it('DMC（DMC- 付きでも無しでも。source: dmc）', async () => {
    const a = await locateBrex('KBWORKS-A-00-00-00-00A-022A-D', { dirs: [csdb] });
    const b = await locateBrex('DMC-KBWORKS-A-00-00-00-00A-022A-D', { dirs: [csdb] });
    expect(a.source).toBe('dmc');
    expect(a.brex.dmCode.modelIdentCode).toBe('KBWORKS');
    expect(b.brex.dmCode.modelIdentCode).toBe('KBWORKS');
  });
  it('見つからないときは reason 付きの BrexLocateError', async () => {
    const reason = async (spec: string | undefined, dirs: string[]) => {
      try {
        await locateBrex(spec, { dirs });
        return undefined;
      } catch (e) {
        return e instanceof BrexLocateError ? e.reason : `other: ${String(e)}`;
      }
    };
    expect(await reason(undefined, [csdb])).toBe('default-not-found');
    expect(await reason(join(csdb, 'nothing.xml'), [])).toBe('file-not-found');
    expect(await reason(join(csdb, 'not-brex.xml'), [])).toBe('not-brex');
    expect(await reason('this is not a dmc', [csdb])).toBe('invalid-spec');
    expect(await reason('KENBAIKI-A-99-00-00-00A-022A-D', [csdb])).toBe('dmc-not-found');
  });
});
