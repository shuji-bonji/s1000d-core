import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { INPUT_LIST_LIMITS, listInputFiles } from './input-listing.js';
import { LocationError, resolveLocations } from './locations.js';

let root: string;
let csdb: string;
let input: string;
let input2: string;
let outside: string;
let home: string;
let canSymlink = true;
beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 's1000d-input-listing-')));
  csdb = join(root, 'csdb');
  input = join(root, 'input');
  input2 = join(root, 'input2');
  outside = join(root, 'outside');
  home = join(root, 'home');
  for (const d of [csdb, input, input2, outside, home]) mkdirSync(d, { recursive: true });
  mkdirSync(join(input, 'dm'), { recursive: true });
  mkdirSync(join(input, '2026-12-12', 'a', 'b'), { recursive: true });
  mkdirSync(join(input, '.git'), { recursive: true });
  mkdirSync(join(input, 'node_modules', 'x'), { recursive: true });
  writeFileSync(join(input, 'dm', 'DMC-B.XML'), '<dmodule/>');
  writeFileSync(join(input, '2026-12-12', 'manual.json'), '{}');
  writeFileSync(join(input, '2026-12-12', 'a', 'b', 'deep.xml'), '<a/>');
  writeFileSync(join(input, 'same.xml'), '<a/>');
  writeFileSync(join(input, '.hidden.xml'), '<a/>');
  writeFileSync(join(input, '.git', 'config'), 'x');
  writeFileSync(join(input, 'node_modules', 'x', 'p.json'), '{}');
  writeFileSync(join(input2, 'same.xml'), '<b/>');
  writeFileSync(join(input2, 'only2.XML'), '<b/>');
  writeFileSync(join(csdb, 'DMC-A.XML'), '<dmodule/>');
  writeFileSync(join(outside, 'secret.txt'), 'SECRET');
  try {
    symlinkSync(join(outside, 'secret.txt'), join(input, 'link.txt'));
    symlinkSync(outside, join(input, 'linkdir'));
  } catch {
    canSymlink = false;
  }
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const loc = (env: Record<string, string>) => resolveLocations({ env, home });
const both = () =>
  loc({ S1000D_CSDB_DIR: csdb, S1000D_INPUT_DIRS: [input, input2].join(delimiter) });

describe('listInputFiles', () => {
  it('入力の置き場所のファイルを、置き場所からの相対パスで、置き場所の順・パスの順に返す', () => {
    const r = listInputFiles({}, both());
    expect(r.inputDirs).toEqual([input, input2]);
    expect(r.files.map((f) => [f.inputDir, f.path])).toEqual([
      [0, '2026-12-12/a/b/deep.xml'],
      [0, '2026-12-12/manual.json'],
      [0, 'dm/DMC-B.XML'],
      [0, 'same.xml'],
      [1, 'only2.XML'],
      [1, 'same.xml'],
    ]);
    expect(r.total).toBe(6);
    expect(r.entryLimitReached).toBe(false);
  });

  it('ドットで始まる名前・node_modules・CSDB の中は返さない', () => {
    const paths = listInputFiles({}, both()).files.map((f) => f.path);
    expect(paths.some((p) => p.includes('.git') || p.includes('.hidden'))).toBe(false);
    expect(paths.some((p) => p.includes('node_modules'))).toBe(false);
    expect(paths).not.toContain('DMC-A.XML');
  });

  it('シンボリックリンクはたどらず、数だけ返す（外のファイルの名前を出さない）', () => {
    if (!canSymlink) return;
    const r = listInputFiles({}, both());
    expect(r.skippedLinks).toBe(2);
    expect(JSON.stringify(r)).not.toContain('secret');
    expect(JSON.stringify(r)).not.toContain(outside);
  });

  it('argument は、他の置き場所にも同じ相対パスがあるときだけ絶対パスにする', () => {
    const files = listInputFiles({}, both()).files;
    const same = files.filter((f) => f.path === 'same.xml');
    expect(same.map((f) => f.argument)).toEqual([
      join(input, 'same.xml'),
      join(input2, 'same.xml'),
    ]);
    expect(files.find((f) => f.path === 'dm/DMC-B.XML')!.argument).toBe('dm/DMC-B.XML');
  });

  it('CSDB に同じ相対パスがあるときも絶対パスにする', () => {
    writeFileSync(join(csdb, 'only2.XML'), '<c/>');
    try {
      const f = listInputFiles({}, both()).files.find((x) => x.path === 'only2.XML')!;
      expect(f.argument).toBe(join(input2, 'only2.XML'));
    } finally {
      rmSync(join(csdb, 'only2.XML'));
    }
  });

  it('under・extensions・match で絞る（拡張子と名前は大文字小文字を区別しない）', () => {
    expect(listInputFiles({ under: '2026-12-12' }, both()).files.map((f) => f.path)).toEqual([
      '2026-12-12/a/b/deep.xml',
      '2026-12-12/manual.json',
    ]);
    expect(listInputFiles({ extensions: ['json'] }, both()).files.map((f) => f.path)).toEqual([
      '2026-12-12/manual.json',
    ]);
    expect(
      listInputFiles({ extensions: ['.xml'], match: 'dmc' }, both()).files.map((f) => f.path),
    ).toEqual(['dm/DMC-B.XML']);
  });

  it('under が無い置き場所は underMissingIn に入る', () => {
    expect(listInputFiles({ under: 'dm' }, both()).underMissingIn).toEqual([1]);
  });

  it('under に絶対パス・~・外へ出るパスを渡すと outside-locations', () => {
    for (const under of [outside, '~/x', '..', '../outside', 'dm/../../outside']) {
      try {
        listInputFiles({ under }, both());
        expect.fail(under);
      } catch (e) {
        expect(e).toBeInstanceOf(LocationError);
        expect((e as LocationError).code).toBe('outside-locations');
        expect((e as LocationError).argument).toBe('under');
      }
    }
  });

  it('under がリンクを通って外へ出るときは開かない', () => {
    if (!canSymlink) return;
    const r = listInputFiles({ under: 'linkdir' }, both());
    expect(r.files).toEqual([]);
    expect(r.underMissingIn).toEqual([0, 1]);
  });

  it('maxDepth より深いフォルダーは開かず、数を返す', () => {
    const r = listInputFiles({ maxDepth: 0 }, both());
    expect(r.files.map((f) => f.path)).toEqual(['same.xml', 'only2.XML', 'same.xml']);
    expect(r.dirsBeyondMaxDepth).toBe(2);
    const r1 = listInputFiles({ maxDepth: 1 }, both());
    expect(r1.files.map((f) => f.path)).not.toContain('2026-12-12/a/b/deep.xml');
    expect(r1.dirsBeyondMaxDepth).toBe(1);
  });

  it('offset・limit で分けて返し、limit は上限で抑える', () => {
    const r = listInputFiles({ offset: 2, limit: 2 }, both());
    expect(r.total).toBe(6);
    expect(r.offset).toBe(2);
    expect(r.files.map((f) => f.path)).toEqual(['dm/DMC-B.XML', 'same.xml']);
    expect(listInputFiles({ limit: 10_000 }, both()).files.length).toBe(6);
    expect(INPUT_LIST_LIMITS.maxLimit).toBe(1000);
  });

  it('何も設定していなければ locations-not-set、CSDB だけなら input-dirs-not-set', () => {
    const code = (l: ReturnType<typeof loc>) => {
      try {
        listInputFiles({}, l);
      } catch (e) {
        return (e as LocationError).code;
      }
      return 'none';
    };
    expect(code(loc({ S1000D_CONFIG: join(root, 'none.json') }))).toBe('locations-not-set');
    expect(code(loc({ S1000D_CONFIG: join(root, 'none.json'), S1000D_CSDB_DIR: csdb }))).toBe(
      'input-dirs-not-set',
    );
  });
});
