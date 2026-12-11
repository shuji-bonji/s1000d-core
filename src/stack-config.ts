/**
 * 利用者が入手した S1000D の配布物の場所（`specDir`）と、プロジェクトの CSDB の場所（`csdbDirs`）を決める。
 *
 * 新しく作るときの既定の S1000D の版（`defaultIssue`）も、ここで決める。
 *
 * ツールの引数のパスを受け付ける場所（CSDB・入力の置き場所 `inputDirs`・レポートの出力先 `reportDir`）も、ここで決める。
 * 引数のパスがその中にあるかは locations.ts が確かめる。
 *
 * 読む順番: 環境変数（`S1000D_SPEC_DIR` / `S1000D_CSDB_DIR` / `S1000D_SCHEMA_DIR` / `S1000D_DEFAULT_ISSUE` /
 * `S1000D_INPUT_DIRS` / `S1000D_REPORT_DIR`）→ 設定ファイル。
 * 設定ファイルの既定の場所は `$XDG_CONFIG_HOME/s1000d-stack/config.json`（`XDG_CONFIG_HOME` が無ければ `~/.config`）。
 * `S1000D_CONFIG` で別の場所を指せる。
 *
 * 設定ファイルを足した理由: Claude Desktop などの MCP ホストは、設定に `env` が無いと子プロセスへ限られた環境変数
 * （HOME・PATH など）しか渡さず、plugin の `env` に書いた `${VAR}` も置き換えない。そのため plugin で入れたサーバーに
 * 配布物の場所を環境変数で渡せない。設定ファイルなら HOME さえ渡れば読める（DECISIONS D-23 の補足）。
 *
 * 配布物そのものはこのパッケージに含めない（D-03）。ここは場所を決めるだけ。
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { DEFAULT_BUILD_ISSUE, isIssueString } from './schema-location.js';

export const SPEC_DIR_ENV = 'S1000D_SPEC_DIR';
export const CSDB_DIR_ENV = 'S1000D_CSDB_DIR';
export const SCHEMA_DIR_ENV = 'S1000D_SCHEMA_DIR';
export const DEFAULT_ISSUE_ENV = 'S1000D_DEFAULT_ISSUE';
export const CONFIG_PATH_ENV = 'S1000D_CONFIG';
/** 入力の置き場所（読むだけ）。CSDB の外のマニュアル・素材・BREX・DM を置く。OS のパスの区切り文字で区切る */
export const INPUT_DIRS_ENV = 'S1000D_INPUT_DIRS';
/** verify_csdb のレポートの出力先 */
export const REPORT_DIR_ENV = 'S1000D_REPORT_DIR';
/**
 * 0.31.0 の許可フォルダー。0.32.0 で廃止し、読まない（設定されていれば警告だけを出す）。
 * CSDB は `csdbDirs`、入力は `inputDirs`、レポートは `reportDir` に移す
 */
export const LEGACY_ALLOWED_DIRS_ENV = 'S1000D_ALLOWED_DIRS';

/** 設定ファイルの中身 */
export interface StackConfigFile {
  /** 配布物を展開したフォルダー */
  specDir?: string;
  /** プロジェクトの CSDB のフォルダー（1 つなら文字列でもよい） */
  csdbDirs?: string[] | string;
  /**
   * 優先して使う XSD のフォルダー（1 つなら文字列でもよい）。`xml_schema_flat/` そのものか、それを含むフォルダー
   * （パッチのフォルダーなど）を書く。配布物の中に、同じ版で中身の違う XSD が複数あるときに、どれを使うかを決める
   */
  schemaDirs?: string[] | string;
  /**
   * 新しく作るとき（データモジュール・パブリケーションモジュール・コメント）の既定の S1000D の版。
   * 文字列で書く（"4.2"、"4.1.A"、"7"）。作る操作が版の指定を省いたときに使う。
   * 既にある文書の読み取り・検証・編集には使わない（文書の版は、文書ごとに読む）
   */
  defaultIssue?: string;
  /**
   * 入力の置き場所（1 つなら文字列でもよい）。読むだけ。ツールの引数の `path`・`manualPath`・素材・BREX のファイルは、
   * CSDB かここの中だけを指せる（locations.ts）。相対パスは設定ファイルのあるフォルダーを基準にする
   */
  inputDirs?: string[] | string;
  /** verify_csdb のレポートの出力先。引数の `reportFile` は、ここからの相対パス */
  reportDir?: string;
  /** 0.31.0 の許可フォルダー。0.32.0 で廃止し、読まない（書かれていれば警告だけを出す） */
  allowedDirs?: unknown;
}

/** どこから決まったか */
export type StackConfigSource = 'env' | 'config';

export interface ResolvedStackConfig {
  specDir?: string;
  specDirSource?: StackConfigSource;
  csdbDirs: string[];
  csdbDirsSource?: StackConfigSource;
  /** 優先して使う XSD のフォルダー（`findSchemaDirs` の `preferred` に渡す）。指定が無ければ空 */
  schemaDirs: string[];
  schemaDirsSource?: StackConfigSource;
  /** 新しく作るときの既定の S1000D の版。指定が無いか、版として読めなければ undefined */
  defaultIssue?: string;
  defaultIssueSource?: StackConfigSource;
  /** 入力の置き場所（書かれたまま。使えるかどうかは locations.ts が確かめる）。指定が無ければ空 */
  inputDirs: string[];
  inputDirsSource?: StackConfigSource;
  /** レポートの出力先（書かれたまま） */
  reportDir?: string;
  reportDirSource?: StackConfigSource;
  /** 廃止した `S1000D_ALLOWED_DIRS` / `allowedDirs` が書かれていた場所（読まない。警告のため） */
  legacyAllowedDirs?: StackConfigSource;
  /** 見に行った設定ファイルのパス */
  configPath: string;
  /** 設定ファイルがあったか */
  configFound: boolean;
  /** 設定ファイルを読めなかった理由（JSON の誤りなど） */
  configError?: string;
  /** 環境変数を使わなかった理由（`${VAR}` が置き換えられずに渡ってきた、など） */
  warnings: string[];
}

export interface ResolveStackConfigOptions {
  /** 既定は process.env */
  env?: NodeJS.ProcessEnv;
  /** 既定は os.homedir() */
  home?: string;
}

/** 設定ファイルの場所 */
export function stackConfigPath(options: ResolveStackConfigOptions = {}): string {
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();
  const explicit = env[CONFIG_PATH_ENV]?.trim();
  if (explicit) return expandHome(explicit, home);
  const base = env.XDG_CONFIG_HOME?.trim() || join(home, '.config');
  return join(base, 's1000d-stack', 'config.json');
}

function expandHome(p: string, home: string): string {
  if (p === '~') return home;
  if (p.startsWith('~/') || p.startsWith('~\\')) return join(home, p.slice(2));
  return p;
}

/** ホストが置き換えなかった `${VAR}` / `$VAR` がそのまま渡ってきたか */
function isUnexpanded(v: string): boolean {
  return /^\$\{[^}]*\}$|^\$[A-Za-z_][A-Za-z0-9_]*$/.test(v.trim());
}

/** 環境変数を読む。空・未置換は undefined（未置換は warnings に書く） */
function readEnv(env: NodeJS.ProcessEnv, name: string, warnings: string[]): string | undefined {
  const v = env[name]?.trim();
  if (!v) return undefined;
  if (isUnexpanded(v)) {
    warnings.push(
      `${name} is the unexpanded text "${v}" (the host did not substitute it); it is ignored and the config file is used instead.`,
    );
    return undefined;
  }
  return v;
}

export function resolveStackConfig(options: ResolveStackConfigOptions = {}): ResolvedStackConfig {
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();
  const configPath = stackConfigPath({ env, home });
  const warnings: string[] = [];
  const out: ResolvedStackConfig = {
    csdbDirs: [],
    schemaDirs: [],
    inputDirs: [],
    configPath,
    configFound: false,
    warnings,
  };

  let file: StackConfigFile | undefined;
  try {
    const text = readFileSync(configPath, 'utf8');
    out.configFound = true;
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
      file = parsed as StackConfigFile;
    else out.configError = 'the config file is not a JSON object';
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    if (err.code !== 'ENOENT') out.configError = err.message;
  }
  // 設定ファイルの相対パスは、設定ファイルのあるフォルダーを基準にする
  const fromFile = (p: string) => {
    const x = expandHome(p.trim(), home);
    return isAbsolute(x) ? x : resolve(join(configPath, '..'), x);
  };

  const envSpec = readEnv(env, SPEC_DIR_ENV, warnings);
  if (envSpec) {
    out.specDir = envSpec;
    out.specDirSource = 'env';
  } else if (typeof file?.specDir === 'string' && file.specDir.trim() !== '') {
    out.specDir = fromFile(file.specDir);
    out.specDirSource = 'config';
  }

  const envCsdb = readEnv(env, CSDB_DIR_ENV, warnings);
  if (envCsdb) {
    out.csdbDirs = envCsdb
      .split(delimiter)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    out.csdbDirsSource = 'env';
  } else if (file?.csdbDirs !== undefined) {
    const list = Array.isArray(file.csdbDirs) ? file.csdbDirs : [file.csdbDirs];
    out.csdbDirs = list
      .filter((s): s is string => typeof s === 'string' && s.trim() !== '')
      .map(fromFile);
    if (out.csdbDirs.length > 0) out.csdbDirsSource = 'config';
  }

  const envSchema = readEnv(env, SCHEMA_DIR_ENV, warnings);
  if (envSchema) {
    out.schemaDirs = envSchema
      .split(delimiter)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    out.schemaDirsSource = 'env';
  } else if (file?.schemaDirs !== undefined) {
    const list = Array.isArray(file.schemaDirs) ? file.schemaDirs : [file.schemaDirs];
    out.schemaDirs = list
      .filter((s): s is string => typeof s === 'string' && s.trim() !== '')
      .map(fromFile);
    if (out.schemaDirs.length > 0) out.schemaDirsSource = 'config';
  }

  // 入力の置き場所。環境変数の相対パスは locations.ts が使えない項目として扱う（基準が決まらないため）。
  // 設定ファイルの相対パスは、ほかの項目と同じく設定ファイルのフォルダーを基準にする
  const envInput = readEnv(env, INPUT_DIRS_ENV, warnings);
  if (envInput) {
    out.inputDirs = envInput
      .split(delimiter)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    out.inputDirsSource = 'env';
  } else if (file?.inputDirs !== undefined && file.inputDirs !== null) {
    const list = Array.isArray(file.inputDirs) ? file.inputDirs : [file.inputDirs];
    out.inputDirs = list
      .filter((s): s is string => typeof s === 'string' && s.trim() !== '')
      .map(fromFile);
    if (out.inputDirs.length > 0) out.inputDirsSource = 'config';
  }

  const envReport = readEnv(env, REPORT_DIR_ENV, warnings);
  if (envReport) {
    out.reportDir = envReport;
    out.reportDirSource = 'env';
  } else if (typeof file?.reportDir === 'string' && file.reportDir.trim() !== '') {
    out.reportDir = fromFile(file.reportDir);
    out.reportDirSource = 'config';
  }

  // 廃止した許可フォルダー。読まずに、書かれていた場所だけを覚える（起動時と instructions で知らせる）
  if (readEnv(env, LEGACY_ALLOWED_DIRS_ENV, []) !== undefined) out.legacyAllowedDirs = 'env';
  else if (file?.allowedDirs !== undefined && file.allowedDirs !== null)
    out.legacyAllowedDirs = 'config';

  // 新しく作るときの既定の版。版として読めない値は使わず、warnings に書く（作る側は組み込みの既定で作る）
  let issueIgnored = false;
  const envIssue = readEnv(env, DEFAULT_ISSUE_ENV, warnings);
  if (envIssue !== undefined && isIssueString(envIssue)) {
    out.defaultIssue = envIssue;
    out.defaultIssueSource = 'env';
  } else {
    if (envIssue !== undefined) {
      issueIgnored = true;
      warnings.push(
        `${DEFAULT_ISSUE_ENV} is "${envIssue}", which is not an S1000D issue (${ISSUE_FORM}); it is ignored.`,
      );
    }
    const fileIssue: unknown = file?.defaultIssue;
    if (typeof fileIssue === 'string' && isIssueString(fileIssue.trim())) {
      out.defaultIssue = fileIssue.trim();
      out.defaultIssueSource = 'config';
    } else if (fileIssue !== undefined && fileIssue !== null && fileIssue !== '') {
      issueIgnored = true;
      warnings.push(
        `"defaultIssue" in ${configPath} is ${JSON.stringify(fileIssue)}, which is not an S1000D issue (${ISSUE_FORM}${typeof fileIssue === 'number' ? '; write it as a string, in quotes' : ''}); it is ignored.`,
      );
    }
  }
  if (out.defaultIssue === undefined && issueIgnored)
    warnings.push(
      `New data modules are built for S1000D Issue ${DEFAULT_BUILD_ISSUE} (the built-in default) unless an issue is given for each build.`,
    );
  return out;
}

const ISSUE_FORM = 'write it like "7", "4.2" or "4.1.A"';

/** 新しく作るときの版が、どこから決まったか。`argument` は呼び出しごとの指定、`default` は組み込みの既定（Issue 7） */
export type BuildIssueSource = 'argument' | StackConfigSource | 'default';

export interface ResolvedBuildIssue {
  /** 作る版 */
  issue: string;
  /** どこから決まったか */
  source: BuildIssueSource;
  /** 作った版と、それがどこから決まったかを書いた文（MCP の応答の注記に使う） */
  note: string;
}

/**
 * 新しく作るときの S1000D の版を決める。順番は、呼び出しごとの指定（`argument`）、設定（`resolveStackConfig` の
 * `defaultIssue`）、組み込みの既定（`DEFAULT_BUILD_ISSUE`）。
 * `argument` が版として読めるかどうかは、ここでは確かめない（作る側の `buildDataModule`・`buildComment` が入力の誤りにする）。
 * 既にある文書の版と照らすことはしない（CSDB は、版の違うオブジェクトが同居し得る。DECISIONS D-46）。
 */
export function resolveBuildIssue(
  argument: string | undefined,
  config: Pick<ResolvedStackConfig, 'defaultIssue' | 'defaultIssueSource' | 'configPath'>,
): ResolvedBuildIssue {
  const how = `${DEFAULT_ISSUE_ENV} or "defaultIssue" in ${config.configPath}`;
  if (argument !== undefined) {
    return {
      issue: argument,
      source: 'argument',
      note: `issue: built for S1000D Issue ${argument}, as given in "issue".`,
    };
  }
  if (config.defaultIssue !== undefined) {
    const source = config.defaultIssueSource ?? 'config';
    const where = source === 'env' ? DEFAULT_ISSUE_ENV : `"defaultIssue" in ${config.configPath}`;
    return {
      issue: config.defaultIssue,
      source,
      note: `issue: built for S1000D Issue ${config.defaultIssue}, the default set by the user in ${where} ("issue" was not passed). Pass "issue" to build for another issue; do not change the setting on your own.`,
    };
  }
  return {
    issue: DEFAULT_BUILD_ISSUE,
    source: 'default',
    note: `issue: built for S1000D Issue ${DEFAULT_BUILD_ISSUE}, the built-in default ("issue" was not passed and no default issue is set). If the project uses another issue, pass "issue", or the user can set ${how}.`,
  };
}

/** 配布物の場所が決まらないときに、利用者へ示す設定の方法（MCP の応答の注記に使う） */
export function specDirHowTo(resolved: ResolvedStackConfig): string {
  return `Set ${SPEC_DIR_ENV} to the folder where the S1000D distribution is extracted, or write {"specDir": "/absolute/path"} to ${resolved.configPath}${resolved.configError ? ` (currently unreadable: ${resolved.configError})` : ''}.`;
}
