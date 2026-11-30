import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  resolveBuildIssue,
  resolveStackConfig,
  specDirHowTo,
  stackConfigPath,
} from './stack-config.js';

let home: string;
beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), 's1000d-core-config-'));
});
afterAll(() => rmSync(home, { recursive: true, force: true }));

const writeConfig = (path: string, body: string) => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, body);
};

describe('stackConfigPath', () => {
  it('既定は ~/.config/s1000d-stack/config.json。XDG_CONFIG_HOME と S1000D_CONFIG で変えられる', () => {
    expect(stackConfigPath({ env: {}, home })).toBe(
      join(home, '.config', 's1000d-stack', 'config.json'),
    );
    expect(stackConfigPath({ env: { XDG_CONFIG_HOME: '/xdg' }, home })).toBe(
      join('/xdg', 's1000d-stack', 'config.json'),
    );
    expect(stackConfigPath({ env: { S1000D_CONFIG: '~/my.json' }, home })).toBe(
      join(home, 'my.json'),
    );
  });
});

describe('resolveStackConfig', () => {
  it('環境変数も設定ファイルも無ければ何も決まらない', () => {
    const r = resolveStackConfig({ env: {}, home });
    expect(r).toMatchObject({ csdbDirs: [], configFound: false, warnings: [] });
    expect(r.specDir).toBeUndefined();
    expect(specDirHowTo(r)).toContain(join(home, '.config', 's1000d-stack', 'config.json'));
  });

  it('環境変数が無ければ設定ファイルを読む（~ と、設定ファイルからの相対パスを展開する）', () => {
    const path = join(home, 'a', 'config.json');
    writeConfig(
      path,
      JSON.stringify({ specDir: '~/specs/issue-7', csdbDirs: ['csdb', '/abs/csdb'] }),
    );
    const r = resolveStackConfig({ env: { S1000D_CONFIG: path }, home });
    expect(r).toMatchObject({
      specDir: join(home, 'specs', 'issue-7'),
      specDirSource: 'config',
      csdbDirs: [join(home, 'a', 'csdb'), '/abs/csdb'],
      csdbDirsSource: 'config',
      configFound: true,
    });
  });

  it('優先して使う XSD のフォルダー（schemaDirs）を、設定ファイルか S1000D_SCHEMA_DIR から読む', () => {
    const path = join(home, 's', 'config.json');
    writeConfig(path, JSON.stringify({ schemaDirs: ['patch-a', '/abs/xml_schema_flat'] }));
    const fromFile = resolveStackConfig({ env: { S1000D_CONFIG: path }, home });
    expect(fromFile.schemaDirs).toEqual([join(home, 's', 'patch-a'), '/abs/xml_schema_flat']);
    expect(fromFile.schemaDirsSource).toBe('config');
    const one = join(home, 's1', 'config.json');
    writeConfig(one, JSON.stringify({ schemaDirs: '/only/one' }));
    expect(resolveStackConfig({ env: { S1000D_CONFIG: one }, home }).schemaDirs).toEqual([
      '/only/one',
    ]);
    const fromEnv = resolveStackConfig({
      env: { S1000D_CONFIG: path, S1000D_SCHEMA_DIR: ['/e/1', '/e/2'].join(delimiter) },
      home,
    });
    expect(fromEnv.schemaDirs).toEqual(['/e/1', '/e/2']);
    expect(fromEnv.schemaDirsSource).toBe('env');
    expect(resolveStackConfig({ env: {}, home }).schemaDirs).toEqual([]);
  });

  it('環境変数があれば設定ファイルより優先する。CSDB は区切り文字で複数', () => {
    const path = join(home, 'b', 'config.json');
    writeConfig(path, JSON.stringify({ specDir: '/from/file', csdbDirs: '/file/csdb' }));
    const r = resolveStackConfig({
      env: {
        S1000D_CONFIG: path,
        S1000D_SPEC_DIR: '/from/env',
        S1000D_CSDB_DIR: ['/x', '/y'].join(delimiter),
      },
      home,
    });
    expect(r).toMatchObject({
      specDir: '/from/env',
      specDirSource: 'env',
      csdbDirs: ['/x', '/y'],
      csdbDirsSource: 'env',
    });
  });

  it('ホストが置き換えなかった ${VAR} は使わず、設定ファイルに戻って注記する', () => {
    const path = join(home, 'c', 'config.json');
    writeConfig(path, JSON.stringify({ specDir: '/from/file' }));
    const r = resolveStackConfig({
      env: { S1000D_CONFIG: path, S1000D_SPEC_DIR: '${S1000D_SPEC_DIR}' },
      home,
    });
    expect(r.specDir).toBe('/from/file');
    expect(r.specDirSource).toBe('config');
    expect(r.warnings[0]).toContain('unexpanded');
  });

  it('読めない設定ファイルは理由を返し、例外を投げない', () => {
    const path = join(home, 'd', 'config.json');
    writeConfig(path, '{ not json');
    const r = resolveStackConfig({ env: { S1000D_CONFIG: path }, home });
    expect(r.configFound).toBe(true);
    expect(r.configError).toBeTruthy();
    expect(r.specDir).toBeUndefined();
    expect(specDirHowTo(r)).toContain('currently unreadable');
  });
});

describe('defaultIssue（新しく作るときの既定の版）', () => {
  it('設定ファイルの defaultIssue か S1000D_DEFAULT_ISSUE から読む。環境変数が優先する', () => {
    const path = join(home, 'i1', 'config.json');
    writeConfig(path, JSON.stringify({ defaultIssue: '4.2' }));
    const fromFile = resolveStackConfig({ env: { S1000D_CONFIG: path }, home });
    expect(fromFile.defaultIssue).toBe('4.2');
    expect(fromFile.defaultIssueSource).toBe('config');
    expect(fromFile.warnings).toEqual([]);
    const fromEnv = resolveStackConfig({
      env: { S1000D_CONFIG: path, S1000D_DEFAULT_ISSUE: '4.1.A' },
      home,
    });
    expect(fromEnv.defaultIssue).toBe('4.1.A');
    expect(fromEnv.defaultIssueSource).toBe('env');
    const none = resolveStackConfig({ env: {}, home });
    expect(none.defaultIssue).toBeUndefined();
    expect(none.defaultIssueSource).toBeUndefined();
    expect(none.warnings).toEqual([]);
  });

  it('版として読めない値は使わず、warnings に書く', () => {
    const path = join(home, 'i2', 'config.json');
    for (const bad of ['Issue 4.2', '4-2', '4.1.a', 4.2, 7, ['4.2']]) {
      writeConfig(path, JSON.stringify({ defaultIssue: bad }));
      const r = resolveStackConfig({ env: { S1000D_CONFIG: path }, home });
      expect(r.defaultIssue).toBeUndefined();
      expect(r.defaultIssueSource).toBeUndefined();
      expect(r.warnings).toHaveLength(2);
      expect(r.warnings[0]).toContain('"defaultIssue"');
      expect(r.warnings[0]).toContain('it is ignored');
      expect(r.warnings[1]).toContain('Issue 7 (the built-in default)');
    }
    // 数で書いたときは、文字列で書くように伝える（4.0 は数にすると 4 になり、版として区別できない）
    writeConfig(path, JSON.stringify({ defaultIssue: 4.2 }));
    expect(resolveStackConfig({ env: { S1000D_CONFIG: path }, home }).warnings[0]).toContain(
      'write it as a string',
    );
  });

  it('環境変数が版として読めなければ、設定ファイルの値を使う', () => {
    const path = join(home, 'i3', 'config.json');
    writeConfig(path, JSON.stringify({ defaultIssue: '4.2' }));
    const r = resolveStackConfig({
      env: { S1000D_CONFIG: path, S1000D_DEFAULT_ISSUE: 'four' },
      home,
    });
    expect(r.defaultIssue).toBe('4.2');
    expect(r.defaultIssueSource).toBe('config');
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain('S1000D_DEFAULT_ISSUE is "four"');
    // 置き換えられずに渡ってきた ${VAR} も同じ
    const unexpanded = resolveStackConfig({
      env: { S1000D_CONFIG: path, S1000D_DEFAULT_ISSUE: '${S1000D_DEFAULT_ISSUE}' },
      home,
    });
    expect(unexpanded.defaultIssue).toBe('4.2');
  });
});

describe('resolveBuildIssue', () => {
  const configPath = '/c/config.json';
  it('引数、設定、組み込みの既定の順で決め、どこから決まったかを返す', () => {
    const set = { defaultIssue: '4.2', defaultIssueSource: 'config' as const, configPath };
    expect(resolveBuildIssue('4.1', set)).toMatchObject({ issue: '4.1', source: 'argument' });
    const fromConfig = resolveBuildIssue(undefined, set);
    expect(fromConfig).toMatchObject({ issue: '4.2', source: 'config' });
    expect(fromConfig.note).toContain('"defaultIssue" in /c/config.json');
    const fromEnv = resolveBuildIssue(undefined, { ...set, defaultIssueSource: 'env' });
    expect(fromEnv).toMatchObject({ issue: '4.2', source: 'env' });
    expect(fromEnv.note).toContain('S1000D_DEFAULT_ISSUE');
    const builtIn = resolveBuildIssue(undefined, { configPath });
    expect(builtIn).toMatchObject({ issue: '7', source: 'default' });
    expect(builtIn.note).toContain('built-in default');
  });
});
