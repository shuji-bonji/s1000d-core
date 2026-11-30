import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Libxml2SchemaValidator } from '../xsd-libxml2.js';
import { readBrex } from '../brex/read.js';
import { formatDmc } from '../dmc.js';
import type { DmRef } from '../types.js';
import { findSchemaDirs, locateXsd, readIssueFromXsd } from './schemas.js';
import { S1000D_DOWNLOADS_URL, schemaIssueNotes } from './issue-notes.js';
import { formatLocalIso, verifyDataModule } from './verify.js';

const fx = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../__fixtures__/${name}`, import.meta.url)), 'utf8');

/**
 * 自作の最小スキーマ。S1000D の XSD の内容は含まない。
 * `xs:import` の解決を確かめるため、`common.xsd` を import して `title` の型をそこから取る。
 */
const COMMON_XSD = `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:test:common" xmlns="urn:test:common" elementFormDefault="qualified">
  <xs:simpleType name="shortText"><xs:restriction base="xs:string"><xs:maxLength value="20"/></xs:restriction></xs:simpleType>
</xs:schema>`;

const BREX_XSD_STUB = (issue: string) => `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:annotation id="version"><xs:documentation>Issue number: ${issue}</xs:documentation></xs:annotation>
  <xs:element name="dmodule"/>
</xs:schema>`;

const NOTE_XSD = `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:c="urn:test:common">
  <xs:import namespace="urn:test:common" schemaLocation="common.xsd"/>
  <xs:element name="note">
    <xs:complexType>
      <xs:sequence>
        <xs:element name="title" type="c:shortText"/>
        <xs:element name="year" type="xs:gYear"/>
      </xs:sequence>
      <xs:attribute name="id" type="xs:ID" use="required"/>
    </xs:complexType>
  </xs:element>
</xs:schema>`;

const noteXml = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<note xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://example.test/S1000D_7/xml_schema_flat/note.xsd" id="n1">
${body}
</note>`;

let root: string;
let flat7: string;
let flat42: string;
const validator = new Libxml2SchemaValidator();

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 's1000d-core-verify-'));
  flat7 = join(root, 'Issue 7 Package', 'xml_schema_flat');
  flat42 = join(root, 'other', 'deeper', 'xml_schema_flat');
  mkdirSync(flat7, { recursive: true });
  mkdirSync(flat42, { recursive: true });
  for (const d of [flat7, flat42]) {
    writeFileSync(join(d, 'common.xsd'), COMMON_XSD);
    writeFileSync(join(d, 'note.xsd'), NOTE_XSD);
  }
  writeFileSync(join(flat7, 'brex.xsd'), BREX_XSD_STUB('7'));
  writeFileSync(join(flat42, 'brex.xsd'), BREX_XSD_STUB('4.2'));
  mkdirSync(join(root, 'node_modules', 'xml_schema_flat'), { recursive: true });
  writeFileSync(join(root, 'node_modules', 'xml_schema_flat', 'brex.xsd'), BREX_XSD_STUB('9'));
  mkdirSync(join(root, 'data_dictionary_7', 'Files', 'xml_schema_flat'), { recursive: true });
  writeFileSync(
    join(root, 'data_dictionary_7', 'Files', 'xml_schema_flat', 'brex.xsd'),
    BREX_XSD_STUB('7'),
  );
});

afterAll(() => {
  validator.dispose();
  rmSync(root, { recursive: true, force: true });
});

describe('findSchemaDirs / readIssueFromXsd / locateXsd', () => {
  it('brex.xsd を含む xml_schema_flat/ を再帰的に探し、版を brex.xsd から読む（node_modules と data_dictionary は見ない）', () => {
    const dirs = findSchemaDirs([root]);
    expect(dirs.map((d) => d.issue).sort()).toEqual(['4.2', '7']);
    expect(dirs.find((d) => d.issue === '7')?.schemaNames).toEqual(['brex', 'common', 'note']);
    expect(readIssueFromXsd(join(flat42, 'brex.xsd'))).toBe('4.2');
  });
  it('候補が複数なら schemaLocation の版に合うものを選ぶ', () => {
    const dirs = findSchemaDirs([root]);
    const r = locateXsd('http://x/S1000D_4-2/xml_schema_flat/note.xsd', dirs);
    expect(r.ok && r.xsdPath).toBe(join(flat42, 'note.xsd'));
    const miss = locateXsd('http://x/S1000D_5-0/xml_schema_flat/note.xsd', dirs);
    expect(!miss.ok && miss.reason).toBe('issue-mismatch');
  });
  it('候補が 1 つでも、文書の版と違えば使わず、足りない版を返す（shuji-bonji/s1000d-stack#33）', () => {
    const only7 = findSchemaDirs([join(root, 'Issue 7 Package')]);
    const miss = locateXsd('http://x/S1000D_4-2/xml_schema_flat/note.xsd', only7);
    expect(miss.ok).toBe(false);
    if (miss.ok) return;
    expect(miss.reason).toBe('issue-mismatch');
    expect(miss.missingIssue).toEqual({ needed: '4.2', found: ['7'] });
    expect(miss.message).toContain('Issue 4.2');
    expect(miss.message).toContain('Issue 7');
    // 版が合えば使う。比べられたので issueNotCompared は付かない
    const hit = locateXsd('http://x/S1000D_7/xml_schema_flat/note.xsd', only7);
    expect(hit.ok && hit.xsdPath).toBe(
      join(root, 'Issue 7 Package', 'xml_schema_flat', 'note.xsd'),
    );
    expect(hit.ok && hit.issueNotCompared).toBeUndefined();
    // options.issue は schemaLocation の版より優先する
    const forced = locateXsd('http://x/S1000D_7/xml_schema_flat/note.xsd', only7, { issue: '4.2' });
    expect(!forced.ok && forced.missingIssue).toEqual({ needed: '4.2', found: ['7'] });
    // "7" と "7.0" は同じ版として扱う
    expect(locateXsd('http://x/S1000D_7-0/xml_schema_flat/note.xsd', only7).ok).toBe(true);
  });
  it('候補が複数で、どの版も文書の版と違うときも、足りない版を返す', () => {
    const dirs = findSchemaDirs([root]);
    const miss = locateXsd('http://x/S1000D_5-0/xml_schema_flat/note.xsd', dirs);
    expect(!miss.ok && miss.missingIssue?.needed).toBe('5.0');
    expect(!miss.ok && [...(miss.missingIssue?.found ?? [])].sort()).toEqual(['4.2', '7']);
  });
  it('候補が 1 つで版を比べられないときは、それを使い、issueNotCompared で知らせる', () => {
    const only7 = findSchemaDirs([join(root, 'Issue 7 Package')]);
    // 文書の版が読めない（schemaLocation がファイル名だけ）
    const noDocIssue = locateXsd('note.xsd', only7);
    expect(noDocIssue.ok && noDocIssue.issueNotCompared).toBe('document');
    // XSD の版が読めない
    const unknown = [{ ...only7[0]!, issue: undefined }];
    const noXsdIssue = locateXsd('http://x/S1000D_4-2/xml_schema_flat/note.xsd', unknown);
    expect(noXsdIssue.ok && noXsdIssue.issueNotCompared).toBe('schema');
    expect(noXsdIssue.ok && noXsdIssue.issue).toBe('4.2');
    const neither = locateXsd('note.xsd', unknown);
    expect(neither.ok && neither.issueNotCompared).toBe('both');
  });
  it('XSD や schemaLocation が無ければ理由を返す', () => {
    const only7 = findSchemaDirs([join(root, 'Issue 7 Package')]);
    const noXsd = locateXsd('http://x/S1000D_7/xml_schema_flat/proced.xsd', only7);
    expect(!noXsd.ok && noXsd.reason).toBe('xsd-not-found');
    const noLoc = locateXsd(undefined, only7);
    expect(!noLoc.ok && noLoc.reason).toBe('no-schema-location');
    const noDir = locateXsd('http://x/S1000D_7/xml_schema_flat/note.xsd', []);
    expect(!noDir.ok && noDir.reason).toBe('no-schema-dir');
  });
});

describe('findSchemaDirs: 同じ版のフォルダーが複数あるとき', () => {
  let spec: string;
  const put = (dir: string, files: Record<string, string>) => {
    mkdirSync(dir, { recursive: true });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  };
  /** 「Issue number」は元の版のまま、URL だけがパッチの版になっている brex.xsd（Issue 4.0 の Patch 4.0.2 と同じ形） */
  const patchStub = (text: string, url: string) =>
    BREX_XSD_STUB(text).replace(
      '</xs:annotation>',
      `</xs:annotation>\n  <xs:annotation><xs:documentation>URL: http://example.test/S1000D_${url}/xml_schema_flat/brex.xsd</xs:documentation></xs:annotation>`,
    );
  beforeAll(() => {
    spec = mkdtempSync(join(tmpdir(), 's1000d-core-schemadirs-'));
    const base = {
      'brex.xsd': BREX_XSD_STUB('4.0'),
      'common.xsd': COMMON_XSD,
      'note.xsd': NOTE_XSD,
    };
    put(join(spec, 'XML Schema package', 'xml_schema_flat'), base);
    // 中身が同じ写し（データ辞書の中）。名前は data_dictionary で始まらない
    put(join(spec, 'Data dictionary', 'Files', 'xml_schema_flat'), base);
    // パッチ: 中身が違い、URL の版だけが細かい
    put(join(spec, 'Patches', '4.0.2', 'xml_schema_flat'), {
      ...base,
      'brex.xsd': patchStub('4.0', '4-0-2'),
    });
    // 同じ版で中身が違うもの（別の場所に置かれた XSD）
    put(join(spec, 'Z other', 'xml_schema_flat'), {
      ...base,
      'note.xsd': NOTE_XSD.replace('xs:gYear', 'xs:string'),
      'only-here.xsd': NOTE_XSD,
    });
    // 絶対 URL で import している写し（オフラインでは解決できない）
    put(join(spec, 'Online copy', 'xml_schema_flat'), {
      ...base,
      'note.xsd': NOTE_XSD.replace(
        'schemaLocation="common.xsd"',
        'schemaLocation="http://example.test/common.xsd"',
      ),
    });
  });
  afterAll(() => rmSync(spec, { recursive: true, force: true }));

  it('URL の版のほうが細かいときは、URL の版を使う', () => {
    expect(readIssueFromXsd(join(spec, 'Patches', '4.0.2', 'xml_schema_flat', 'brex.xsd'))).toBe(
      '4.0.2',
    );
    expect(readIssueFromXsd(join(spec, 'XML Schema package', 'xml_schema_flat', 'brex.xsd'))).toBe(
      '4.0',
    );
  });
  it('英字の付いたパッチの XSD は、元の版と別の版として読み、その版を宣言した文書だけに使う', () => {
    const dir = mkdtempSync(join(tmpdir(), 's1000d-core-patch-letter-'));
    try {
      const base = {
        'brex.xsd': patchStub('4.1', '4-1'),
        'common.xsd': COMMON_XSD,
        'note.xsd': NOTE_XSD,
      };
      put(join(dir, 'xml-schema-package', 'Schemas'), base);
      // Issue 4.1 の Patch 4.1.A と同じ形: 「Issue number: 4.1」のまま、URL だけが S1000D_4-1-A
      put(join(dir, 'patches', 'Patch 4.1.A', 'xml_schema_flat'), {
        ...base,
        'brex.xsd': patchStub('4.1', '4-1-A'),
      });
      const patchDir = join(dir, 'patches', 'Patch 4.1.A', 'xml_schema_flat');
      const baseDir = join(dir, 'xml-schema-package', 'Schemas');
      expect(readIssueFromXsd(join(patchDir, 'brex.xsd'))).toBe('4.1.A');
      expect(readIssueFromXsd(join(baseDir, 'brex.xsd'))).toBe('4.1');
      const dirs = findSchemaDirs([dir]);
      expect(dirs.map((d) => d.issue)).toEqual(['4.1.A', '4.1']);
      const patch = locateXsd('http://x/S1000D_4-1-A/xml_schema_flat/note.xsd', dirs);
      expect(patch.ok && patch.xsdPath).toBe(join(patchDir, 'note.xsd'));
      expect(patch.ok && patch.issue).toBe('4.1.A');
      expect(patch.ok && patch.otherCandidates).toBeUndefined();
      const plain = locateXsd('http://x/S1000D_4-1/xml_schema_flat/note.xsd', dirs);
      expect(plain.ok && plain.xsdPath).toBe(join(baseDir, 'note.xsd'));
      expect(plain.ok && plain.otherCandidates).toBeUndefined();
      // 片方の版しか置いていなければ、もう片方の版の文書は検証しない
      const onlyBase = locateXsd('http://x/S1000D_4-1-A/xml_schema_flat/note.xsd', [dirs[1]!]);
      expect(onlyBase.ok).toBe(false);
      expect(!onlyBase.ok && onlyBase.missingIssue).toEqual({ needed: '4.1.A', found: ['4.1'] });
      const onlyPatch = locateXsd('http://x/S1000D_4-1/xml_schema_flat/note.xsd', [dirs[0]!]);
      expect(!onlyPatch.ok && onlyPatch.missingIssue).toEqual({ needed: '4.1', found: ['4.1.A'] });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('中身が同じ写しは 1 つにまとめ、データ辞書でない側を残す。絶対 URL で import する写しは除く', () => {
    const dirs = findSchemaDirs([spec]);
    expect(dirs.map((d) => d.dir.slice(spec.length + 1))).toEqual([
      join('Patches', '4.0.2', 'xml_schema_flat'),
      join('XML Schema package', 'xml_schema_flat'),
      join('Z other', 'xml_schema_flat'),
    ]);
    const pkg = dirs.find((d) => d.dir.includes('XML Schema package'))!;
    expect(pkg.alsoAt).toEqual([join(spec, 'Data dictionary', 'Files', 'xml_schema_flat')]);
    expect(pkg.fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(dirs.map((d) => d.issue)).toEqual(['4.0.2', '4.0', '4.0']);
  });
  it('同じ版で中身の違うフォルダーがあれば、先頭を使い、ほかを otherCandidates で知らせる', () => {
    const dirs = findSchemaDirs([spec]);
    const r = locateXsd('http://x/S1000D_4-0/xml_schema_flat/note.xsd', dirs);
    expect(r.ok && r.xsdPath).toBe(join(spec, 'XML Schema package', 'xml_schema_flat', 'note.xsd'));
    expect(r.ok && r.otherCandidates?.map((d) => d.dir)).toEqual([
      join(spec, 'Z other', 'xml_schema_flat'),
    ]);
    const patch = locateXsd('http://x/S1000D_4-0-2/xml_schema_flat/note.xsd', dirs);
    expect(patch.ok && patch.xsdPath).toBe(
      join(spec, 'Patches', '4.0.2', 'xml_schema_flat', 'note.xsd'),
    );
    expect(patch.ok && patch.otherCandidates).toBeUndefined();
  });
  it('利用者が選んだフォルダー（preferred）を先頭へ移す。親のフォルダーを挙げてもよい', () => {
    const z = join(spec, 'Z other');
    const dirs = findSchemaDirs([spec], { preferred: [z] });
    expect(dirs[0]!.dir).toBe(join(z, 'xml_schema_flat'));
    expect(dirs[0]!.preferred).toBe(true);
    expect(dirs.slice(1).some((d) => d.preferred)).toBe(false);
    const r = locateXsd('http://x/S1000D_4-0/xml_schema_flat/note.xsd', dirs);
    expect(r.ok && r.xsdPath).toBe(join(z, 'xml_schema_flat', 'note.xsd'));
    expect(r.ok && r.otherCandidates?.map((d) => d.dir)).toEqual([
      join(spec, 'XML Schema package', 'xml_schema_flat'),
    ]);
    // 版の違う文書は、選んだフォルダーではなく、版の合うフォルダーを使う
    const patch = locateXsd('http://x/S1000D_4-0-2/xml_schema_flat/note.xsd', dirs);
    expect(patch.ok && patch.xsdPath).toBe(
      join(spec, 'Patches', '4.0.2', 'xml_schema_flat', 'note.xsd'),
    );
  });
  it('中身が同じ写しのうち、利用者が選んだ側を残す。探す元の外のフォルダーも、選べば探す', () => {
    const dict = join(spec, 'Data dictionary', 'Files', 'xml_schema_flat');
    const dirs = findSchemaDirs([join(spec, 'XML Schema package')], { preferred: [dict] });
    expect(dirs.map((d) => d.dir)).toEqual([dict]);
    expect(dirs[0]!.alsoAt).toEqual([join(spec, 'XML Schema package', 'xml_schema_flat')]);
    // 無いフォルダーを選んでも、誤りにしない
    expect(findSchemaDirs([spec], { preferred: [join(spec, 'missing')] })).toHaveLength(3);
  });
  it('版の書かれていない文書は、その XSD を持つフォルダーが 1 つだけならそれを使う', () => {
    const dirs = findSchemaDirs([spec]);
    const one = locateXsd('only-here.xsd', dirs);
    expect(one.ok && one.xsdPath).toBe(join(spec, 'Z other', 'xml_schema_flat', 'only-here.xsd'));
    expect(one.ok && one.issueNotCompared).toBe('document');
    const many = locateXsd('note.xsd', dirs);
    expect(!many.ok && many.reason).toBe('issue-mismatch');
    // 文書の版が分からないので、足りない版は言えない
    expect(!many.ok && many.missingIssue).toBeUndefined();
  });
});

describe('Libxml2SchemaValidator', () => {
  it('xs:import を解決して検証でき、違反には行番号が付く', async () => {
    const schema = await validator.load(join(flat7, 'note.xsd'));
    const ok = schema.validate(noteXml('  <title>Hello</title>\n  <year>2026</year>'));
    expect(ok.valid).toBe(true);
    expect(ok.validator).toMatch(/^libxml2-wasm/);

    const bad = schema.validate(noteXml('  <title>Hello</title>\n  <year>abcd</year>\n  <extra/>'));
    expect(bad.valid).toBe(false);
    expect(bad.wellFormed).toBe(true);
    expect(bad.errors.map((e) => e.line)).toContain(4);
    expect(bad.errors.some((e) => /abcd|gYear/.test(e.message))).toBe(true);
  });
  it('先頭に BOM がある文書も検証でき、行番号は BOM の無い文書と同じ', async () => {
    const schema = await validator.load(join(flat7, 'note.xsd'));
    const ok = schema.validate(`\uFEFF${noteXml('  <title>Hello</title>\n  <year>2026</year>')}`);
    expect(ok.wellFormed).not.toBe(false);
    expect(ok.valid).toBe(true);
    const bad = schema.validate(
      `\uFEFF${noteXml('  <title>Hello</title>\n  <year>abcd</year>\n  <extra/>')}`,
    );
    expect(bad.valid).toBe(false);
    expect(bad.errors.map((e) => e.line)).toContain(4);
  });
  it('フォルダーが違えば、同じ名前の import を、その XSD のフォルダーのもので解決する', async () => {
    // 版の違う配布物と同じ形: 2 つのフォルダーに同じ名前の common.xsd があり、定義している型の名前が違う
    const other = join(root, 'other-issue', 'xml_schema_flat');
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, 'common.xsd'), COMMON_XSD.replace('shortText', 'oldText'));
    writeFileSync(join(other, 'note.xsd'), NOTE_XSD.replace('c:shortText', 'c:oldText'));
    writeFileSync(join(flat7, 'memo.xsd'), NOTE_XSD.replace('name="note"', 'name="memo"'));
    const fresh = new Libxml2SchemaValidator();
    try {
      await fresh.load(join(flat7, 'note.xsd'));
      // 別のフォルダーの XSD を読み込む（common.xsd が入れ替わる）
      const b = await fresh.load(join(other, 'note.xsd'));
      expect(b.validate(noteXml('  <title>Hello</title>\n  <year>2026</year>')).valid).toBe(true);
      // 元のフォルダーの、まだコンパイルしていない XSD。元のフォルダーの common.xsd（shortText）で解決できること
      const memo = await fresh.load(join(flat7, 'memo.xsd'));
      const xml = noteXml('  <title>Hello</title>\n  <year>2026</year>').replace(/note/g, 'memo');
      expect(memo.validate(xml).valid).toBe(true);
    } finally {
      fresh.dispose();
    }
  });
  it('整形式でない文書は wellFormed: false', async () => {
    const schema = await validator.load(join(flat7, 'note.xsd'));
    const r = schema.validate('<note><title>x</title>');
    expect(r.valid).toBe(false);
    expect(r.wellFormed).toBe(false);
    expect(r.errors.length).toBeGreaterThan(0);
  });
  it('同じ XSD は 2 度コンパイルしない', async () => {
    const a = await validator.load(join(flat7, 'note.xsd'));
    const b = await validator.load(join(flat7, 'note.xsd'));
    expect(a).toBe(b);
  });
  it('読めない XSD は SchemaLoadError', async () => {
    await expect(validator.load(join(flat7, 'missing.xsd'))).rejects.toThrow(/Cannot read XSD/);
  });
});

describe('verifyDataModule', () => {
  const projectBrex = readBrex(fx('kenbaiki-brex.xml'));
  const baseBrex = readBrex(fx('kenbaiki-base-brex.xml'));
  if (!projectBrex.ok || !baseBrex.ok) throw new Error('fixture BREX failed to parse');
  const resolver = (ref: DmRef) => {
    const dmc = formatDmc(ref.dmCode);
    if (dmc === 'KENBAIKI-A-00-00-00-00A-022A-D') return projectBrex.value;
    if (dmc === 'KBWORKS-A-00-00-00-00A-022A-D') return baseBrex.value;
    return undefined;
  };
  const fixedNow = () => new Date(2026, 9, 24, 23, 50, 0);

  it('BREX の工程を行っても、brexDmRef が無く層も渡されなければ、passed ではなく not-run と理由', async () => {
    const noRef = fx('kenbaiki-descript.xml').replace(/<brexDmRef>[\s\S]*?<\/brexDmRef>/, '');
    expect(noRef).not.toContain('brexDmRef');
    const r = await verifyDataModule(noRef, { brex: { resolver }, now: fixedNow });
    expect(r.status.brex.layers).toBe(0);
    expect(r.status.brex.unresolved).toEqual([]);
    expect(r.status.brex.state).toBe('not-run');
    expect(r.status.brex.reason).toBe('no brexDmRef in the document and no BREX layer was given');
    // 層を渡せば照合したことになる（brexDmRef が無くても）
    const layer = readBrex(fx('kenbaiki-brex.xml'));
    if (!layer.ok) throw new Error('fixture');
    const withLayer = await verifyDataModule(noRef, {
      brex: { resolver, extraLayers: [layer.value] },
      now: fixedNow,
    });
    expect(withLayer.status.brex.layers).toBe(1);
    expect(withLayer.status.brex.state).not.toBe('not-run');
    expect(withLayer.status.brex.reason).toBeUndefined();
  });
  it('brexDmRef があるのに BREX が見つからないときは、これまでどおり incomplete', async () => {
    const r = await verifyDataModule(fx('kenbaiki-descript.xml'), {
      brex: { resolver: () => undefined },
      now: fixedNow,
    });
    expect(r.status.brex.layers).toBe(0);
    expect(r.status.brex.state).toBe('incomplete');
  });
  it('文書の版と違う版の XSD しか無いと、検証せずに schema-not-found と足りない版を返す（shuji-bonji/s1000d-stack#33）', async () => {
    // 文書は Issue 4.2、置いてある XSD は Issue 7 だけ
    const xml = fx('kenbaiki-descript.xml').replace('S1000D_7/', 'S1000D_4-2/');
    const r = await verifyDataModule(xml, {
      schema: { validator, schemaDirs: [join(root, 'Issue 7 Package')] },
      now: fixedNow,
    });
    expect(r.status.target.issue).toBe('4.2');
    expect(r.status.schema.state).toBe('schema-not-found');
    expect(r.status.schema.reason).toMatch(/^issue-mismatch/);
    expect(r.status.schema.missingIssue).toEqual({ needed: '4.2', found: ['7'] });
    expect(r.status.schema.xsdPath).toBeUndefined();
    expect(r.schema.errors).toEqual([]);
    // 注記: 検証していないこと、足りない版、配布物を入手して置くまでの操作
    const notes = schemaIssueNotes(r.status.schema, '/spec');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('NOT run');
    expect(notes[0]).toContain('Issue 4.2');
    expect(notes[0]).toContain(S1000D_DOWNLOADS_URL);
    expect(notes[0]).toContain('S1000D_SPEC_DIR=/spec');
    expect(notes[0]).toContain('list_schemas');
  });
  it('版を比べられないまま検証したら、issueNotCompared と注記を返す。比べられたら何も付かない', async () => {
    const noIssue =
      '<note xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="note.xsd"><title>t</title><year>2026</year></note>';
    const r = await verifyDataModule(noIssue, {
      schema: { validator, schemaDirs: [join(root, 'Issue 7 Package')] },
      now: fixedNow,
    });
    expect(['valid', 'invalid']).toContain(r.status.schema.state);
    expect(r.status.schema.issueNotCompared).toBe('document');
    expect(schemaIssueNotes(r.status.schema)[0]).toContain('were not compared');
    const withIssue = await verifyDataModule(
      noIssue.replace('"note.xsd"', '"http://x/S1000D_7/xml_schema_flat/note.xsd"'),
      { schema: { validator, schemaDirs: [join(root, 'Issue 7 Package')] }, now: fixedNow },
    );
    expect(withIssue.status.schema.issueNotCompared).toBeUndefined();
    expect(schemaIssueNotes(withIssue.status.schema)).toEqual([]);
  });
  it('XSD が無いと schema-not-found、BREX は照合できる', async () => {
    const r = await verifyDataModule(fx('kenbaiki-descript.xml'), {
      schema: { validator, schemaDirs: [] },
      brex: { resolver },
      now: fixedNow,
    });
    expect(r.status.wellFormed).toBe(true);
    expect(r.status.target.schemaName).toBe('descript');
    expect(r.status.target.issue).toBe('7');
    expect(r.status.schema.state).toBe('schema-not-found');
    expect(r.status.schema.reason).toMatch(/^no-schema-dir/);
    // 自作の説明 DM は、テスト用に自作 BREX への違反を意図的に含む（brex.test.ts と同じデータ）
    expect(r.status.brex.state).toBe('violations');
    expect(r.status.brex.layers).toBe(2);
    expect(r.status.brex.violationCount).toBeGreaterThan(0);
    expect(r.status.brex.unresolved).toEqual([]);
    expect(r.brex?.layers.length).toBe(2);
    expect(r.status.references.state).toBe('not-run');
    expect(r.status.checkedAt).toBe(formatLocalIso(fixedNow()));
  });
  it('省略した工程は not-run', async () => {
    const r = await verifyDataModule(fx('kenbaiki-descript.xml'), { now: fixedNow });
    expect(r.status.schema.state).toBe('not-run');
    expect(r.status.brex.state).toBe('not-run');
    expect(r.brex).toBeUndefined();
  });
  it('XSD の違反は invalid と errorCount、整形式でなければ wellFormed: false', async () => {
    const dirs = findSchemaDirs([join(root, 'Issue 7 Package')]);
    const bad = await verifyDataModule(noteXml('  <title>x</title>\n  <year>abcd</year>'), {
      schema: { validator, schemaDirs: dirs },
    });
    expect(bad.status.schema.state).toBe('invalid');
    expect(bad.status.schema.errorCount).toBe(1);
    expect(bad.status.schema.issue).toBe('7');
    expect(bad.schema.errors[0].line).toBe(4);

    const good = await verifyDataModule(noteXml('  <title>x</title>\n  <year>2026</year>'), {
      schema: { validator, schemaDirs: dirs },
    });
    expect(good.status.schema.state).toBe('valid');

    const broken = await verifyDataModule('<note><title>', {
      schema: { validator, schemaDirs: dirs },
    });
    expect(broken.status.wellFormed).toBe(false);
    expect(broken.status.schema.state).toBe('not-run');
    expect(broken.status.schema.reason).toMatch(/not well-formed/);
  });
});
