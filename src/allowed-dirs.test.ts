import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  OutsideAllowedDirsError,
  allowedDirsStartupNote,
  assertPathAllowed,
  isPathAllowed,
  resolveAllowedDirs,
} from './allowed-dirs.js';

let root: string;
let inside: string;
let outside: string;
let sibling: string;
let home: string;
let canSymlink = true;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 's1000d-allowed-'));
  inside = join(root, 'work');
  outside = join(root, 'outside');
  sibling = join(root, 'work-other');
  home = join(root, 'home');
  for (const d of [inside, outside, sibling, home]) mkdirSync(d, { recursive: true });
  writeFileSync(join(inside, 'a.xml'), '<a/>');
  writeFileSync(join(outside, 'secret.txt'), 'SECRET');
  writeFileSync(join(sibling, 'b.xml'), '<b/>');
  try {
    symlinkSync(join(outside, 'secret.txt'), join(inside, 'link.txt'));
    symlinkSync(outside, join(inside, 'linkdir'));
  } catch {
    canSymlink = false;
  }
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const env = (v?: string) => ({ env: v === undefined ? {} : { S1000D_ALLOWED_DIRS: v }, home });

describe('resolveAllowedDirs', () => {
  it('環境変数も設定ファイルも無ければ制限しない', () => {
    const a = resolveAllowedDirs(env());
    expect(a.enabled).toBe(false);
    expect(isPathAllowed(join(outside, 'secret.txt'), a)).toBe(true);
    expect(allowedDirsStartupNote(a)).toMatch(/is not set/);
  });

  it('空の環境変数は、設定しないのと同じ', () => {
    expect(resolveAllowedDirs(env('  ')).enabled).toBe(false);
  });

  it('相対パス・存在しないパス・ファイルの項目は使わず、許可を増やさない', () => {
    const a = resolveAllowedDirs(
      env(['relative/dir', join(root, 'nope'), join(inside, 'a.xml')].join(delimiter)),
    );
    expect(a.enabled).toBe(true);
    expect(a.dirs).toEqual([]);
    expect(a.ignored).toHaveLength(3);
    expect(isPathAllowed(join(inside, 'a.xml'), a)).toBe(false);
    expect(allowedDirsStartupNote(a)).toMatch(/every path given in a tool argument is refused/);
  });

  it('設定ファイルの allowedDirs も読む（相対パスは設定ファイルのフォルダーが基準）', () => {
    const cfgDir = join(root, 'cfg');
    mkdirSync(join(cfgDir, 'csdb'), { recursive: true });
    writeFileSync(join(cfgDir, 'config.json'), JSON.stringify({ allowedDirs: ['csdb'] }));
    const a = resolveAllowedDirs({ env: { S1000D_CONFIG: join(cfgDir, 'config.json') }, home });
    expect(a.enabled).toBe(true);
    expect(a.source).toBe('config');
    expect(isPathAllowed(join(cfgDir, 'csdb', 'x.xml'), a)).toBe(true);
    expect(isPathAllowed(join(cfgDir, 'config.json'), a)).toBe(false);
  });

  it('設定ファイルの allowedDirs が空の配列なら、書いていないのと同じ', () => {
    const cfgDir = join(root, 'cfg-empty');
    mkdirSync(cfgDir, { recursive: true });
    writeFileSync(join(cfgDir, 'config.json'), JSON.stringify({ allowedDirs: [] }));
    expect(
      resolveAllowedDirs({ env: { S1000D_CONFIG: join(cfgDir, 'config.json') }, home }).enabled,
    ).toBe(false);
  });
});

describe('isPathAllowed / assertPathAllowed', () => {
  it('中のファイル・フォルダー自身・まだ無いパスは通る', () => {
    const a = resolveAllowedDirs(env(inside));
    expect(isPathAllowed(join(inside, 'a.xml'), a)).toBe(true);
    expect(isPathAllowed(inside, a)).toBe(true);
    expect(isPathAllowed(join(inside, 'new', 'deep', 'x.json'), a)).toBe(true);
  });

  it('外・名前の前半だけが同じ隣のフォルダー・.. で外へ出るパスは断る', () => {
    const a = resolveAllowedDirs(env(inside));
    expect(isPathAllowed(join(outside, 'secret.txt'), a)).toBe(false);
    expect(isPathAllowed(join(sibling, 'b.xml'), a)).toBe(false);
    expect(isPathAllowed(join(inside, '..', 'outside', 'secret.txt'), a)).toBe(false);
    expect(isPathAllowed(join(outside, 'new', 'x.json'), a)).toBe(false);
  });

  it('中に置いたシンボリックリンクが外を指していれば断る（ファイル・フォルダーとも）', () => {
    if (!canSymlink) return;
    const a = resolveAllowedDirs(env(inside));
    expect(isPathAllowed(join(inside, 'link.txt'), a)).toBe(false);
    expect(isPathAllowed(join(inside, 'linkdir', 'secret.txt'), a)).toBe(false);
    expect(isPathAllowed(join(inside, 'linkdir', 'new', 'x.json'), a)).toBe(false);
  });

  it('複数の項目のどれかの中にあれば通る', () => {
    const a = resolveAllowedDirs(env([inside, outside].join(delimiter)));
    expect(isPathAllowed(join(outside, 'secret.txt'), a)).toBe(true);
    expect(isPathAllowed(join(sibling, 'b.xml'), a)).toBe(false);
  });

  it('断るときは引数の名前・渡した文字列・許可したフォルダーを持ち、リンクの先は書かない', () => {
    if (!canSymlink) return;
    const a = resolveAllowedDirs(env(inside));
    const given = join(inside, 'link.txt');
    let error: unknown;
    try {
      assertPathAllowed(given, 'path', a);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(OutsideAllowedDirsError);
    const e = error as OutsideAllowedDirsError;
    expect(e.reason).toBe('OUTSIDE_ALLOWED_DIRS');
    expect(e.argument).toBe('path');
    expect(e.path).toBe(given);
    expect(e.allowedDirs).toEqual(a.dirs);
    expect(JSON.stringify({ m: e.message, ...e })).not.toContain('secret.txt');
    expect(e.message).toContain('S1000D_ALLOWED_DIRS');
  });
});
