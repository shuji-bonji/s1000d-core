import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  LocationError,
  assertWritablePath,
  hasLocations,
  locationsInstructionsPrefix,
  locationsStartupLines,
  rejectRemovedArguments,
  resolveLocations,
  resolveReadPath,
  resolveReportFile,
} from './locations.js';
import { walkCsdbDirs } from './csdb-source.js';

let root: string;
let csdb: string;
let input: string;
let input2: string;
let reports: string;
let outside: string;
let sibling: string;
let home: string;
let canSymlink = true;
beforeAll(() => {
  // macOS の /var は /private/var へのリンク。相対パスは実際のパスの置き場所を基準に解くので、比べやすいよう実際のパスにする
  root = realpathSync(mkdtempSync(join(tmpdir(), 's1000d-locations-')));
  csdb = join(root, 'csdb');
  input = join(root, 'input');
  input2 = join(root, 'input2');
  reports = join(root, 'reports');
  outside = join(root, 'outside');
  sibling = join(root, 'input-other');
  home = join(root, 'home');
  for (const d of [csdb, input, input2, reports, outside, sibling, home])
    mkdirSync(d, { recursive: true });
  mkdirSync(join(input, '2026-12-12'), { recursive: true });
  writeFileSync(join(csdb, 'DMC-A.XML'), '<dmodule/>');
  writeFileSync(join(input, '2026-12-12', 'manual.json'), '{}');
  writeFileSync(join(input, 'same.xml'), '<a/>');
  writeFileSync(join(input2, 'same.xml'), '<b/>');
  writeFileSync(join(outside, 'secret.txt'), 'SECRET');
  writeFileSync(join(sibling, 'b.xml'), '<b/>');
  try {
    symlinkSync(join(outside, 'secret.txt'), join(input, 'link.txt'));
    symlinkSync(outside, join(reports, 'linkdir'));
  } catch {
    canSymlink = false;
  }
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const opts = (env: Record<string, string> = {}) => ({ env, home });
const configured = (extra: Record<string, string> = {}) =>
  resolveLocations(
    opts({
      S1000D_CSDB_DIR: csdb,
      S1000D_INPUT_DIRS: [input, input2].join(delimiter),
      S1000D_REPORT_DIR: reports,
      ...extra,
    }),
  );

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    if (e instanceof LocationError) return e.code;
    throw e;
  }
  return undefined;
}

describe('resolveLocations', () => {
  it('何も設定しなければ場所は無く、起動時に目立つ告知と instructions の先頭を出す', () => {
    const loc = resolveLocations(opts());
    expect(hasLocations(loc)).toBe(false);
    expect(locationsStartupLines(loc).join('\n')).toMatch(/NOT CONFIGURED/);
    expect(locationsInstructionsPrefix(loc)).toMatch(/^IMPORTANT — NOT CONFIGURED/);
  });

  it('設定すれば告知は場所の一覧になり、instructions の先頭は空', () => {
    const loc = configured();
    expect(hasLocations(loc)).toBe(true);
    expect(locationsStartupLines(loc).join('\n')).toMatch(/CSDB \(read and write\)/);
    expect(locationsInstructionsPrefix(loc)).toBe('');
  });

  it('環境変数の相対パス・存在しないフォルダーは使わず、ignored に書く', () => {
    const loc = resolveLocations(
      opts({ S1000D_INPUT_DIRS: ['relative/dir', join(root, 'nope')].join(delimiter) }),
    );
    expect(loc.inputDirs).toEqual([]);
    expect(loc.ignored.map((i) => i.value)).toEqual(['relative/dir', join(root, 'nope')]);
  });

  it('廃止した S1000D_ALLOWED_DIRS は読まず、告知と instructions に書く', () => {
    const loc = resolveLocations(opts({ S1000D_ALLOWED_DIRS: input }));
    expect(loc.legacyAllowedDirs).toBe('env');
    expect(hasLocations(loc)).toBe(false);
    expect(locationsStartupLines(loc).join('\n')).toMatch(/no longer read/);
    expect(locationsInstructionsPrefix(loc)).toMatch(/NOTE: S1000D_ALLOWED_DIRS is no longer read/);
  });

  it('設定ファイルの inputDirs・reportDir・allowedDirs も読む', () => {
    const cfg = join(root, 'config.json');
    writeFileSync(
      cfg,
      JSON.stringify({
        csdbDirs: [csdb],
        inputDirs: input,
        reportDir: reports,
        allowedDirs: [root],
      }),
    );
    const loc = resolveLocations(opts({ S1000D_CONFIG: cfg }));
    expect(loc.inputDirs).toHaveLength(1);
    expect(loc.reportDir).toBeDefined();
    expect(loc.legacyAllowedDirs).toBe('config');
  });
});

describe('resolveReadPath', () => {
  it('場所が無ければ locations-not-set', () => {
    const loc = resolveLocations(opts());
    expect(codeOf(() => resolveReadPath(join(csdb, 'DMC-A.XML'), 'path', loc))).toBe(
      'locations-not-set',
    );
  });

  it('CSDB と入力の置き場所の中の絶対パスは、そのまま返す', () => {
    const loc = configured();
    expect(resolveReadPath(join(csdb, 'DMC-A.XML'), 'path', loc)).toBe(join(csdb, 'DMC-A.XML'));
    const m = join(input, '2026-12-12', 'manual.json');
    expect(resolveReadPath(m, 'manualPath', loc)).toBe(m);
  });

  it('外の絶対パス・名前の前方だけが同じ兄弟フォルダー・~ は outside-locations', () => {
    const loc = configured();
    expect(codeOf(() => resolveReadPath(join(outside, 'secret.txt'), 'path', loc))).toBe(
      'outside-locations',
    );
    expect(codeOf(() => resolveReadPath(join(sibling, 'b.xml'), 'path', loc))).toBe(
      'outside-locations',
    );
    expect(codeOf(() => resolveReadPath('~/x.xml', 'path', loc))).toBe('outside-locations');
  });

  it('中にあるシンボリックリンクが外を指していれば outside-locations', () => {
    if (!canSymlink) return;
    const loc = configured();
    expect(codeOf(() => resolveReadPath(join(input, 'link.txt'), 'path', loc))).toBe(
      'outside-locations',
    );
    expect(codeOf(() => resolveReadPath('link.txt', 'path', loc))).toBe('outside-locations');
  });

  it('相対パスは各置き場所を基準に解き、1 か所だけならそれを返す', () => {
    const loc = configured();
    expect(resolveReadPath('2026-12-12/manual.json', 'manualPath', loc)).toBe(
      join(input, '2026-12-12', 'manual.json'),
    );
    expect(resolveReadPath('DMC-A.XML', 'path', loc)).toBe(join(csdb, 'DMC-A.XML'));
  });

  it('相対パスが 2 か所で見つかれば ambiguous-path（候補を返す）', () => {
    const loc = configured();
    try {
      resolveReadPath('same.xml', 'path', loc);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(LocationError);
      expect((e as LocationError).code).toBe('ambiguous-path');
      expect((e as LocationError).extra.candidates).toEqual([
        join(input, 'same.xml'),
        join(input2, 'same.xml'),
      ]);
    }
  });

  it('相対パスがどこにも無ければ file-not-found、.. で外に出れば outside-locations', () => {
    const loc = configured();
    expect(codeOf(() => resolveReadPath('nope.xml', 'path', loc))).toBe('file-not-found');
    expect(codeOf(() => resolveReadPath('../outside/secret.txt', 'path', loc))).toBe(
      'outside-locations',
    );
  });
});

describe('assertWritablePath', () => {
  it('CSDB の中は書ける。入力の置き場所は read-only-location', () => {
    const loc = configured();
    expect(() => assertWritablePath(join(csdb, 'DMC-A.XML'), 'path', loc)).not.toThrow();
    expect(codeOf(() => assertWritablePath(join(input, 'same.xml'), 'path', loc))).toBe(
      'read-only-location',
    );
  });
});

describe('resolveReportFile', () => {
  it('出力先からの相対パス（サブフォルダー可）を絶対パスにする', () => {
    const loc = configured();
    expect(resolveReportFile('2026-12-12/csdb-verify.json', 'reportFile', loc)).toBe(
      join(loc.reportDir!, '2026-12-12', 'csdb-verify.json'),
    );
  });

  it.each([
    ['/tmp/x.json'],
    ['../x.json'],
    ['a/../x.json'],
    ['a//x.json'],
    ['./x.json'],
    ['x.txt'],
    ['a\\x.json'],
    ['a b.json'],
    ['~/x.json'],
    [''],
  ])('%j は invalid-report-file', (v) => {
    expect(codeOf(() => resolveReportFile(v, 'reportFile', configured()))).toBe(
      'invalid-report-file',
    );
  });

  it('出力先が無ければ report-dir-not-set', () => {
    const loc = resolveLocations(opts({ S1000D_CSDB_DIR: csdb }));
    expect(codeOf(() => resolveReportFile('x.json', 'reportFile', loc))).toBe('report-dir-not-set');
  });

  it('サブフォルダーがシンボリックリンクで外を指していれば outside-locations', () => {
    if (!canSymlink) return;
    expect(codeOf(() => resolveReportFile('linkdir/x.json', 'reportFile', configured()))).toBe(
      'outside-locations',
    );
  });
});

describe('rejectRemovedArguments', () => {
  it('廃止した引数が渡されたら argument-removed、無ければ何もしない', () => {
    expect(codeOf(() => rejectRemovedArguments({ csdbDirs: ['/x'] }, { csdbDirs: 'x' }))).toBe(
      'argument-removed',
    );
    expect(codeOf(() => rejectRemovedArguments({ path: 'a' }, { csdbDirs: 'x' }))).toBeUndefined();
  });
});

describe('walkCsdbDirs', () => {
  it('深さ・件数の上限で打ち切り、理由を返す', () => {
    const deep = join(root, 'deep');
    mkdirSync(join(deep, 'a', 'b', 'c'), { recursive: true });
    writeFileSync(join(deep, 'a', 'b', 'c', 'DMC-X.XML'), '<x/>');
    const files: string[] = [];
    const t = walkCsdbDirs([deep], (_r, p) => files.push(p), { maxDepth: 2, maxEntries: 100 });
    expect(t).toMatchObject({ reason: 'max-depth', limit: 2 });
    expect(files).toEqual([]);
    const t2 = walkCsdbDirs([deep], () => undefined, { maxDepth: 10, maxEntries: 2 });
    expect(t2).toMatchObject({ reason: 'max-entries', limit: 2 });
    expect(walkCsdbDirs([deep], () => undefined)).toBeUndefined();
  });
});
