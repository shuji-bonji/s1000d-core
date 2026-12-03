/**
 * 利用者が入手した S1000D の配布物（Issue 4.0・4.1・4.2・7）のサンプルで、DML・DDN・UPF・IMF・
 * SCORM コンテンツパッケージの識別を読めることを確かめる（shuji-bonji/s1000d-stack#41）。
 * 配布物は再配布できないため（DECISIONS D-03）、`S1000D_SPEC_TESTS=1` のときだけ動かす。
 *
 * 場所は `S1000D_SPEC_ROOT`（既定: ../../specs/s1000d — s1000d-stack の配置に合わせた相対パス）。無い版は飛ばす。
 * 値は 2026-12-03 の実測（s1000d-stack の docs/notes/issue-41-survey.md）。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  formatScormContentPackageCode,
  formatUpdateCode,
  readNonDmIdent,
  type NonDmIdent,
} from './data-module.js';
import { formatDdnCode, formatDmlCode } from './dml/index.js';
import { defaultXmlEngine } from './xml/index.js';

const enabled = process.env.S1000D_SPEC_TESTS === '1';
const specRoot = resolve(process.env.S1000D_SPEC_ROOT ?? '../../specs/s1000d');

/** `dir` の下（サブフォルダーも）で、名前が `name` のファイルを探す */
function find(dir: string, name: string): string | undefined {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) {
      const r = find(p, name);
      if (r) return r;
    } else if (e === name) return p;
  }
  return undefined;
}

/** 読んだ識別を、コードの文字列と発行番号（`issueNumber`-`inWork`）にする */
function summary(i: NonDmIdent): string {
  const code = i.dmlCode
    ? formatDmlCode(i.dmlCode)
    : i.ddnCode
      ? formatDdnCode(i.ddnCode)
      : i.updateCode
        ? formatUpdateCode(i.updateCode)
        : i.scormContentPackageCode
          ? formatScormContentPackageCode(i.scormContentPackageCode)
          : (i.imfCode ?? '');
  return i.issueInfo ? `${code} ${i.issueInfo.issueNumber}-${i.issueInfo.inWork}` : code;
}

/** [配布物のフォルダー, ファイル名, 期待する識別] */
const SAMPLES: [string, string, string][] = [
  [
    'issue-7',
    'DML-S1000DBIKE-B6865-S-2026-00001_001-00.XML',
    'S1000DBIKE-B6865-S-2026-00001 001-00',
  ],
  ['issue-7', 'DDN-S1000DBIKE-B6865-B6865-2026-00001.XML', 'S1000DBIKE-B6865-B6865-2026-00001'],
  [
    'issue-7',
    'UPF-S1000DLIGHTING-AAA-D00-00-00-00AA-00GA-D_004-00_EN-US.XML',
    'UPF-S1000DLIGHTING-AAA-D00-00-00-00AA-00GA-D 004-00',
  ],
  ['issue-7', 'IMF-C0419-S1000D0360-001-01_003-00.XML', 'C0419-S1000D0360-001-01 003-00'],
  [
    'issue-4.2',
    'DML-S1000DBIKE-B6865-S-2016-00002_001-00.XML',
    'S1000DBIKE-B6865-S-2016-00002 001-00',
  ],
  // ファイル名は年と連番の間が `_`。XML の ddnCode から読む
  ['issue-4.2', 'DDN-S1000DBIKE-B6865-B6865-2016_00001.XML', 'S1000DBIKE-B6865-B6865-2016-00001'],
  ['issue-4.2', 'IMF-C0419-S1000D0360-001-01_001-00.XML', 'C0419-S1000D0360-001-01 001-00'],
  // ファイル名の発行番号は 001-01 だが、XML の issueInfo は 001-00
  [
    'issue-4.1',
    'DML-S1000DBIKE-C3002-C-2012-00001_001-01.XML',
    'S1000DBIKE-C3002-C-2012-00001 001-00',
  ],
  [
    'issue-4.1',
    'UPF-S1000DLIGHTING-AAA-D00-00-00-00AA-00GA-D_001-00_EN-US.XML',
    'UPF-S1000DLIGHTING-AAA-D00-00-00-00AA-00GA-D 001-00',
  ],
  // ファイル名に年は無い。XML の ddnCode には yearOfDataIssue がある
  ['issue-4.0', 'DDN-S1000DBIKE-06RT9-U8025-00001.xml', 'S1000DBIKE-06RT9-U8025-2011-00001'],
  ['issue-4.0', 'SMC-S1000DBIKE-06RT9-00001-00.xml', 'S1000DBIKE-06RT9-00001-00 001-00'],
];

describe.skipIf(!enabled)('配布物のサンプルの識別（DML・DDN・UPF・IMF・SCORM、#41）', () => {
  for (const [dir, name, expected] of SAMPLES) {
    const root = join(specRoot, dir);
    it.skipIf(!existsSync(root))(`${dir} ${name}`, () => {
      const path = find(root, name);
      expect(path, `${name} not found under ${root}`).toBeDefined();
      const ident = readNonDmIdent(defaultXmlEngine.parse(readFileSync(path!, 'utf8')).document);
      expect(summary(ident)).toBe(expected);
    });
  }
});
