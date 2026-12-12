/**
 * ツールの引数で受け取るパスを、起動時に設定した場所（CSDB・入力の置き場所・レポートの出力先）の中に限る（0.32.0）。
 *
 * 場所は目的ごとに分け、設定した場所そのものを許可範囲にする（0.31.0 の `allowedDirs` は廃止）。
 *
 * | 場所 | 設定 | 引数から | 書く |
 * | --- | --- | --- | --- |
 * | CSDB | `S1000D_CSDB_DIR` / `csdbDirs` | `path` などで指せる | writer が先頭のフォルダーへ書く。`path` への書き戻しも CSDB の中だけ |
 * | 入力の置き場所 | `S1000D_INPUT_DIRS` / `inputDirs` | `path`・`fromPath`・`manualPath`・素材・BREX のファイル | 書かない（読むだけ） |
 * | レポートの出力先 | `S1000D_REPORT_DIR` / `reportDir` | `reportFile`（ここからの相対パス） | verify_csdb のレポートだけ |
 *
 * 引数のパスは、絶対パスか、置き場所（入力の置き場所と CSDB の各フォルダー）からの相対パス。相対パスは各フォルダーを基準に解き、
 * 見つかるのが 1 か所だけならそれを使う。2 か所以上なら `ambiguous-path` で断る。
 * どの場所の中かは、シンボリックリンクを解いた実際のパスで比べる。まだ無いパスは、存在する最も近い親の実際のパスに残りをつなぐ。
 *
 * 環境変数・設定ファイルに書かれた場所（`csdbDirs`・`specDir` など）は確かめない。サーバーを起動した人が書いた値であり、
 * ツールの引数（LLM が渡す値）とは扱いを分ける。pdf-writer-mcp 0.34.0 の考え方に合わせた。
 *
 * 対象外: 確かめてから読み書きするまでの間にリンクの先を差し替えること（同じマシンで別のプロセスを動かせる相手）。
 */
import { existsSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  CSDB_DIR_ENV,
  INPUT_DIRS_ENV,
  LEGACY_ALLOWED_DIRS_ENV,
  REPORT_DIR_ENV,
  resolveStackConfig,
  type ResolveStackConfigOptions,
  type ResolvedStackConfig,
  type StackConfigSource,
} from './stack-config.js';

/** 設定した場所（使えるものは実際のパス） */
export interface Locations {
  /** CSDB の使えるフォルダー（実際のパス）。読み書き */
  csdbDirs: string[];
  /** 入力の置き場所の使えるフォルダー（実際のパス）。読むだけ */
  inputDirs: string[];
  /** レポートの出力先（実際のパス）。無ければ undefined */
  reportDir?: string;
  /** 使えない項目（相対パスの環境変数・存在しない・フォルダーでない）。書かれたまま */
  ignored: { setting: 'csdbDirs' | 'inputDirs' | 'reportDir'; value: string }[];
  /** 見に行った設定ファイルのパス */
  configPath: string;
  /** 廃止した `S1000D_ALLOWED_DIRS` / `allowedDirs` が書かれていた場所（読まない） */
  legacyAllowedDirs?: StackConfigSource;
}

/** 誤りの種類。サーバーは `{"error": {"code", "path": "/<argument>", "detail", ...extra}}` の形で返す */
export type LocationErrorCode =
  /** CSDB も入力の置き場所も設定されていない */
  | 'locations-not-set'
  /** 設定した場所の外 */
  | 'outside-locations'
  /** 相対パスが、2 か所以上の置き場所で見つかった */
  | 'ambiguous-path'
  /** 相対パスが、どの置き場所にも無い */
  | 'file-not-found'
  /** 入力の置き場所（読むだけ）のファイルへ書こうとした */
  | 'read-only-location'
  /** レポートの出力先が設定されていない */
  | 'report-dir-not-set'
  /** `reportFile` の形が違う（絶対パス・`..`・`.json` 以外など） */
  | 'invalid-report-file'
  /** 廃止した引数（`csdbDirs`・`reportPath`）が渡された */
  | 'argument-removed'
  /** 入力の置き場所が設定されていない（CSDB はある）。一覧するものが無い（0.33.0） */
  | 'input-dirs-not-set';

/** 場所の検査で断ったときの誤り。message・各項目に、シンボリックリンクの先のパスは入れない */
export class LocationError extends Error {
  constructor(
    readonly code: LocationErrorCode,
    /** 引数の名前（`path`、`manualPath`、`manual/assets/<id>/source/path` など） */
    readonly argument: string,
    readonly detail: string,
    /** 応答の error に足す項目（`candidates`・`csdbDirs`・`inputDirs` など） */
    readonly extra: Record<string, unknown> = {},
  ) {
    super(detail);
    this.name = 'LocationError';
  }
}

function realDir(d: string): string | undefined {
  try {
    if (!statSync(d).isDirectory()) return undefined;
    return realpathSync(d);
  } catch {
    return undefined;
  }
}

/** 設定から、使える場所を決める */
export function locationsFromConfig(
  config: Pick<
    ResolvedStackConfig,
    | 'csdbDirs'
    | 'csdbDirsSource'
    | 'inputDirs'
    | 'inputDirsSource'
    | 'reportDir'
    | 'reportDirSource'
    | 'configPath'
    | 'legacyAllowedDirs'
  >,
): Locations {
  const ignored: Locations['ignored'] = [];
  const csdbDirs: string[] = [];
  for (const d of config.csdbDirs) {
    // CSDB は 0.31.0 まで相対パスの環境変数も（起動したフォルダーを基準に）使っていた。索引と同じ扱いにする
    const real = realDir(d);
    if (real === undefined) ignored.push({ setting: 'csdbDirs', value: d });
    else if (!csdbDirs.includes(real)) csdbDirs.push(real);
  }
  const inputDirs: string[] = [];
  for (const d of config.inputDirs) {
    // 環境変数の相対パスは基準が決まらないので使わない（設定ファイルの相対パスは stack-config.ts が絶対パスにしてある）
    const real = isAbsolute(d) ? realDir(d) : undefined;
    if (real === undefined) ignored.push({ setting: 'inputDirs', value: d });
    else if (!inputDirs.includes(real)) inputDirs.push(real);
  }
  let reportDir: string | undefined;
  if (config.reportDir !== undefined) {
    reportDir = isAbsolute(config.reportDir) ? realDir(config.reportDir) : undefined;
    if (reportDir === undefined) ignored.push({ setting: 'reportDir', value: config.reportDir });
  }
  return {
    csdbDirs,
    inputDirs,
    reportDir,
    ignored,
    configPath: config.configPath,
    legacyAllowedDirs: config.legacyAllowedDirs,
  };
}

/** 環境変数 → 設定ファイルの順に読む。呼ぶたびに読み直す（設定ファイルを直したら再起動なしで効く） */
export function resolveLocations(options: ResolveStackConfigOptions = {}): Locations {
  return locationsFromConfig(resolveStackConfig(options));
}

/** CSDB か入力の置き場所が 1 つでも使えるか */
export function hasLocations(loc: Locations): boolean {
  return loc.csdbDirs.length > 0 || loc.inputDirs.length > 0;
}

/**
 * パスの実際の場所。存在しなければ、存在する最も近い親の実際のパスに残りをつなぐ。
 * 返すのは比べるためだけの値で、応答には書かない（リンクの先をもらさないため）
 */
function realLocation(p: string): string {
  let current = resolve(p);
  const rest: string[] = [];
  for (;;) {
    if (existsSync(current)) {
      try {
        return join(realpathSync(current), ...rest);
      } catch {
        // 読めない（権限など）。そのままの場所で比べる
        return join(current, ...rest);
      }
    }
    const parent = dirname(current);
    if (parent === current) return join(current, ...rest);
    rest.unshift(basename(current));
    current = parent;
  }
}

function isWithin(child: string, parent: string): boolean {
  if (child === parent) return true;
  const rel = relative(parent, child);
  return rel !== '' && !rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel);
}

/** 設定の書き方（誤りの本文と、起動時の告知に使う） */
export function locationsHowTo(configPath: string): string {
  return (
    `Set ${CSDB_DIR_ENV} (the CSDB; read and write) and, for files kept outside the CSDB, ${INPUT_DIRS_ENV} (read only) in the server's env, ` +
    `or write {"csdbDirs": ["/absolute/csdb"], "inputDirs": ["/absolute/input"]} to ${configPath} ` +
    `(plugin installs: use the config file, because plugin hosts do not pass environment variables). Then restart the client.`
  );
}

function notSet(argument: string, loc: Locations): LocationError {
  return new LocationError(
    'locations-not-set',
    argument,
    `"${argument}" names a file, but no CSDB folder and no input folder is set for this server, so no path is accepted. ` +
      locationsHowTo(loc.configPath),
    { configPath: loc.configPath },
  );
}

function outside(argument: string, p: string, loc: Locations, why = ''): LocationError {
  return new LocationError(
    'outside-locations',
    argument,
    `${argument} "${p}" is outside the folders this server may use${why}. ` +
      `Paths may name a file inside the CSDB (${CSDB_DIR_ENV} / "csdbDirs") or an input folder (${INPUT_DIRS_ENV} / "inputDirs"), ` +
      `as an absolute path or relative to one of them: ` +
      [...loc.inputDirs, ...loc.csdbDirs].join(', ') +
      '. Use a path inside one of them, or ask the user to put the file there.',
    { csdbDirs: loc.csdbDirs, inputDirs: loc.inputDirs },
  );
}

/**
 * 引数のパス（読む）を、設定した場所の中の絶対パスにする。外なら LocationError を投げる（読むより前に呼ぶ）。
 *
 * - 絶対パス: 実際のパスが CSDB か入力の置き場所の中なら、そのまま（`resolve` した形で）返す。ファイルが無くても返す
 *   （有無は呼ぶ側が `file-not-found` にする）
 * - 相対パス: 入力の置き場所 → CSDB の順に各フォルダーを基準に解き、存在するものが 1 つならそれを返す
 * - `~` で始まるパスは展開しない（外として断る）
 *
 * `loc` を省くと、その場で設定を読む
 */
export function resolveReadPath(
  p: string,
  argument: string,
  loc: Locations = resolveLocations(),
): string {
  const bases = [...loc.inputDirs, ...loc.csdbDirs];
  if (bases.length === 0) throw notSet(argument, loc);
  if (p === '~' || p.startsWith('~/') || p.startsWith('~\\'))
    throw outside(argument, p, loc, ' ("~" is not expanded)');
  if (isAbsolute(p)) {
    const real = realLocation(p);
    if (bases.some((b) => isWithin(real, b))) return resolve(p);
    throw outside(argument, p, loc);
  }
  const found: { path: string; real: string }[] = [];
  let escaped = false;
  for (const base of bases) {
    const abs = resolve(base, p);
    const real = realLocation(abs);
    if (!isWithin(real, base)) {
      escaped = true;
      continue;
    }
    if (existsSync(abs) && !found.some((f) => f.real === real)) found.push({ path: abs, real });
  }
  if (found.length === 1) return found[0]!.path;
  if (found.length > 1)
    throw new LocationError(
      'ambiguous-path',
      argument,
      `${argument} "${p}" was found in more than one folder: ${found.map((f) => f.path).join(', ')}. Give an absolute path, or a relative path that names only one of them.`,
      { candidates: found.map((f) => f.path) },
    );
  if (escaped) throw outside(argument, p, loc, ' (it leaves the folder it is relative to)');
  throw new LocationError(
    'file-not-found',
    argument,
    `${argument} "${p}" was not found relative to any of these folders: ${bases.join(', ')}.`,
    { searched: bases },
  );
}

/** パスが CSDB の中か */
export function isInCsdb(p: string, loc: Locations = resolveLocations()): boolean {
  const real = realLocation(p);
  return loc.csdbDirs.some((d) => isWithin(real, d));
}

/**
 * 引数のパス（`resolveReadPath` の戻り値）へ書いてよいか。書けるのは CSDB の中だけ。
 * 入力の置き場所は読むだけなので `read-only-location` で断る
 */
export function assertWritablePath(
  p: string,
  argument: string,
  loc: Locations = resolveLocations(),
): void {
  if (isInCsdb(p, loc)) return;
  throw new LocationError(
    'read-only-location',
    argument,
    `${argument} "${p}" is not inside the CSDB (${CSDB_DIR_ENV} / "csdbDirs"), so it is not written back. ` +
      `Input folders (${INPUT_DIRS_ENV} / "inputDirs") are read only. The result is returned without writing; ` +
      `to keep it in the CSDB, build or copy it there instead.`,
    { csdbDirs: loc.csdbDirs },
  );
}

const REPORT_SEGMENT_RE = /^[A-Za-z0-9._-]+$/;

/**
 * `reportFile`（レポートの出力先からの相対パス）を、書き込む絶対パスにする。サブフォルダーは書けるが、作るのは呼ぶ側。
 * 絶対パス・`..`・`.`・空の部分・`\`・`.json` 以外は `invalid-report-file`。出力先が無ければ `report-dir-not-set`
 */
export function resolveReportFile(
  reportFile: string,
  argument = 'reportFile',
  loc: Locations = resolveLocations(),
): string {
  const v = reportFile.trim();
  const segments = v.split('/');
  const invalid = (why: string) =>
    new LocationError(
      'invalid-report-file',
      argument,
      `${argument} "${reportFile}" ${why}. Give a path relative to the report folder, such as "csdb-verify.json" or "2026-12-12/csdb-verify.json" (letters, digits, ".", "_", "-" and "/" only; ending in .json).`,
    );
  if (v === '') throw invalid('is empty');
  if (isAbsolute(v) || v.startsWith('~')) throw invalid('is not a relative path');
  if (v.includes('\\')) throw invalid('contains "\\"');
  if (segments.some((s) => s === '' || s === '.' || s === '..'))
    throw invalid('has an empty, "." or ".." part');
  if (!segments.every((s) => REPORT_SEGMENT_RE.test(s)))
    throw invalid('contains a character that is not allowed');
  if (!/\.json$/i.test(v)) throw invalid('does not end in .json');
  if (loc.reportDir === undefined)
    throw new LocationError(
      'report-dir-not-set',
      argument,
      `No report folder is set, so "${argument}" cannot be written. Set ${REPORT_DIR_ENV} in the server's env, or write {"reportDir": "/absolute/reports"} to ${loc.configPath}, then restart the client. Without "${argument}" the report is returned in the response only.`,
      { configPath: loc.configPath },
    );
  const abs = join(loc.reportDir, ...segments);
  // サブフォルダーがシンボリックリンクで外を指していないか
  if (!isWithin(realLocation(abs), loc.reportDir))
    throw new LocationError(
      'outside-locations',
      argument,
      `${argument} "${reportFile}" leads outside the report folder ${loc.reportDir}.`,
      { reportDir: loc.reportDir },
    );
  return abs;
}

/**
 * 廃止した引数が渡されたら断る（黙って無視すると、別の CSDB を読んだ・書いたと気づかれないため）。
 * `removed` は引数の名前 → 代わりに使うものの説明
 */
export function rejectRemovedArguments(
  args: Record<string, unknown>,
  removed: Record<string, string>,
): void {
  for (const [name, instead] of Object.entries(removed)) {
    if (args[name] === undefined) continue;
    throw new LocationError(
      'argument-removed',
      name,
      `The "${name}" argument was removed in @shuji-bonji/s1000d-core 0.32.0 (locations are set when the server starts, not by tool arguments). ${instead}`,
    );
  }
}

/** 廃止した引数 `csdbDirs` の代わり（誤りの本文） */
export const CSDB_DIRS_ARGUMENT_REMOVED = `Do not pass it: the CSDB is ${CSDB_DIR_ENV} or "csdbDirs" in the config file. To use another CSDB, ask the user to change that setting (or to register another server with its own setting) and restart the client.`;

/** 廃止した引数 `reportPath` の代わり（誤りの本文） */
export const REPORT_PATH_ARGUMENT_REMOVED = `Pass "reportFile" instead: a path relative to the report folder (${REPORT_DIR_ENV} or "reportDir" in the config file), such as "2026-12-12/csdb-verify.json".`;

/** 起動時に標準エラーへ書く行。未設定なら目立つ告知 */
export function locationsStartupLines(loc: Locations = resolveLocations()): string[] {
  const lines: string[] = [];
  if (!hasLocations(loc)) {
    const bar = '='.repeat(72);
    lines.push(
      bar,
      'IMPORTANT: S1000D locations are NOT CONFIGURED.',
      'No CSDB folder and no input folder is set, so every tool call that takes a file path',
      '(path, fromPath, manualPath, assetBaseDir, asset paths, a BREX file) is refused, and nothing',
      'can be looked up in or written to a CSDB. Calls that pass the document as "xml" still work.',
      locationsHowTo(loc.configPath),
      bar,
    );
  } else {
    lines.push(
      `CSDB (read and write): ${loc.csdbDirs.length > 0 ? loc.csdbDirs.join(', ') : '(none)'}`,
      `Input folders (read only): ${loc.inputDirs.length > 0 ? loc.inputDirs.join(', ') : '(none)'}`,
      `Report folder: ${loc.reportDir ?? `(none; set ${REPORT_DIR_ENV} to write verify_csdb reports to files)`}`,
    );
  }
  if (loc.ignored.length > 0)
    lines.push(
      `Ignored (not an absolute path to an existing folder): ${loc.ignored.map((i) => `${i.setting}=${i.value}`).join(', ')}`,
    );
  if (loc.legacyAllowedDirs !== undefined) lines.push(legacyAllowedDirsNote(loc));
  return lines;
}

function legacyAllowedDirsNote(loc: Locations): string {
  const where =
    loc.legacyAllowedDirs === 'env'
      ? LEGACY_ALLOWED_DIRS_ENV
      : `"allowedDirs" in ${loc.configPath}`;
  return `${where} is no longer read (removed in @shuji-bonji/s1000d-core 0.32.0). Move the CSDB to ${CSDB_DIR_ENV} / "csdbDirs", files kept outside the CSDB to ${INPUT_DIRS_ENV} / "inputDirs" (read only), and the report folder to ${REPORT_DIR_ENV} / "reportDir", then remove it.`;
}

/**
 * `initialize` の instructions の先頭に置く文。未設定なら `IMPORTANT — NOT CONFIGURED`、廃止した設定があればその注記。
 * どちらも無ければ空文字
 */
export function locationsInstructionsPrefix(loc: Locations = resolveLocations()): string {
  const parts: string[] = [];
  if (!hasLocations(loc))
    parts.push(
      `IMPORTANT — NOT CONFIGURED: no CSDB folder and no input folder is set for this server, so every tool call that takes a file path (path, fromPath, manualPath, assetBaseDir, asset paths, a BREX file) is refused with "locations-not-set", and nothing can be looked up in or written to a CSDB. Calls that pass the document as "xml" still work. Tell the user to set ${CSDB_DIR_ENV} (and, for files kept outside the CSDB, ${INPUT_DIRS_ENV}) in the server's env, or to write {"csdbDirs": ["/absolute/csdb"], "inputDirs": ["/absolute/input"]} to ${loc.configPath} (plugin installs: use the config file), then restart the client.`,
    );
  if (loc.legacyAllowedDirs !== undefined) parts.push(`NOTE: ${legacyAllowedDirsNote(loc)}`);
  return parts.length > 0 ? parts.join('\n\n') + '\n\n' : '';
}

/** instructions に入れる、場所の決まりの説明（4 サーバー共通） */
export const LOCATIONS_INSTRUCTIONS = `Locations are set when the server starts, never by tool arguments: the CSDB (${CSDB_DIR_ENV} or "csdbDirs" in ~/.config/s1000d-stack/config.json; read and write), input folders for files kept outside the CSDB (${INPUT_DIRS_ENV} or "inputDirs"; read only) and the report folder (${REPORT_DIR_ENV} or "reportDir"). A path argument may be absolute or relative to one of the CSDB or input folders; it must name a file inside them. Errors about locations come back as {"error": {"code", "path", "detail"}}: "locations-not-set" (no CSDB or input folder is set; tell the user how to set it, from detail), "outside-locations" (nothing was read or written; use a path inside the listed folders, do not look for another path to get around it, and tell the user if the file they want is outside), "ambiguous-path" (the relative path is in more than one folder; pick one of "candidates"), "read-only-location" (an input folder is not written to), "argument-removed" (csdbDirs / reportPath are no longer arguments). To find a file in the input folders, call list_inputs of s1000d-reader-mcp when it is connected (it returns paths to pass as they are); otherwise use the paths the user gives, or that a manual names. Do not guess paths.`;
