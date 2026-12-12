/**
 * 入力の置き場所（`S1000D_INPUT_DIRS` / `inputDirs`）の中のファイルを一覧する（0.33.0）。
 *
 * 読むだけ。返すのは、置き場所からの相対パス（区切りは `/`）と、そのパスを引数にそのまま渡せるかどうかだけ。
 * 置き場所の外は見ない。シンボリックリンクはファイルもフォルダーもたどらず、数だけ返す（リンクの先をもらさないため）。
 * ドットで始まる名前と `node_modules` は見ない。深さ・見た項目の数・返す件数に上限がある。
 *
 * CSDB の中は一覧しない（DM などは s1000d-reader-mcp の list_data_modules が返す）。
 */
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, normalize, relative, resolve, sep } from 'node:path';
import { INPUT_DIRS_ENV } from './stack-config.js';
import {
  hasLocations,
  LocationError,
  locationsHowTo,
  resolveLocations,
  type Locations,
} from './locations.js';

/** 一覧の上限 */
export const INPUT_LIST_LIMITS = {
  /** 深さの既定（置き場所の直下が 0） */
  defaultMaxDepth: 5,
  /** 深さの上限 */
  maxDepth: 20,
  /** 1 回に返す件数の既定 */
  defaultLimit: 200,
  /** 1 回に返す件数の上限 */
  maxLimit: 1000,
  /** 見るファイルとフォルダーの数（すべての置き場所の合計） */
  maxEntries: 100_000,
} as const;

export interface ListInputsOptions {
  /** 各置き場所の中のこのフォルダーから一覧する（置き場所からの相対パス） */
  under?: string;
  /** 拡張子で絞る（`.xml`・`json` など。大文字小文字は区別しない） */
  extensions?: string[];
  /** ファイル名に含む文字（大文字小文字は区別しない） */
  match?: string;
  /** 降りる深さ（0 は直下だけ） */
  maxDepth?: number;
  offset?: number;
  limit?: number;
}

export interface InputFileEntry {
  /** 置き場所からの相対パス（区切りは `/`） */
  path: string;
  /** `inputDirs` の何番目の置き場所か */
  inputDir: number;
  /**
   * 他のツールの `path` などに渡す値。相対パスが他の置き場所（CSDB を含む）でも見つかるときは、
   * 取り違えないよう絶対パスにする
   */
  argument: string;
  size: number;
  /** 最終更新（ISO 8601） */
  modified: string;
}

export interface ListInputsResult {
  /** 入力の置き場所（実際のパス） */
  inputDirs: string[];
  /** 条件に合ったファイルの数（上限で止めたときは、それまでの数） */
  total: number;
  offset: number;
  files: InputFileEntry[];
  /** 深さの上限で開かなかったフォルダーの数 */
  dirsBeyondMaxDepth: number;
  /** 見なかったシンボリックリンクの数 */
  skippedLinks: number;
  /** 見た項目の数の上限で止めたか（true なら total は全体ではない） */
  entryLimitReached: boolean;
  /** `under` が無かった置き場所 */
  underMissingIn: number[];
}

function toSlash(p: string): string {
  return sep === '/' ? p : p.split(sep).join('/');
}

/** `under` を確かめる。絶対パス・`~`・置き場所の外へ出るものは断る */
function checkUnder(under: string, loc: Locations): string {
  const bad = (why: string) =>
    new LocationError(
      'outside-locations',
      'under',
      `under "${under}" ${why}. Give a folder relative to the input folders (${loc.inputDirs.join(', ')}), such as "dm" or "2026-12-12".`,
      { inputDirs: loc.inputDirs },
    );
  if (isAbsolute(under) || under.startsWith('~')) throw bad('must be a relative path');
  const n = normalize(under);
  if (n === '..' || n.startsWith('..' + sep)) throw bad('leaves the input folder');
  return n === '.' ? '' : n;
}

/**
 * 入力の置き場所の中のファイルを一覧する。
 *
 * - 入力の置き場所が無いとき: CSDB も無ければ `locations-not-set`、CSDB だけなら `input-dirs-not-set` の LocationError
 * - 並びは置き場所の順、その中はパスの文字列順
 */
export function listInputFiles(
  options: ListInputsOptions = {},
  loc: Locations = resolveLocations(),
): ListInputsResult {
  if (loc.inputDirs.length === 0) {
    if (!hasLocations(loc))
      throw new LocationError(
        'locations-not-set',
        'inputDirs',
        `No CSDB folder and no input folder is set for this server. ${locationsHowTo(loc.configPath)}`,
        { configPath: loc.configPath },
      );
    throw new LocationError(
      'input-dirs-not-set',
      'inputDirs',
      `No input folder is set for this server, so there is nothing to list. Files kept outside the CSDB are read from ${INPUT_DIRS_ENV} or "inputDirs" in ${loc.configPath}; ask the user to set it and restart the client. The objects in the CSDB are listed by list_data_modules.`,
      { configPath: loc.configPath, csdbDirs: loc.csdbDirs },
    );
  }
  const under = options.under !== undefined ? checkUnder(options.under, loc) : '';
  const maxDepth = clamp(
    options.maxDepth,
    INPUT_LIST_LIMITS.defaultMaxDepth,
    0,
    INPUT_LIST_LIMITS.maxDepth,
  );
  const limit = clamp(options.limit, INPUT_LIST_LIMITS.defaultLimit, 1, INPUT_LIST_LIMITS.maxLimit);
  const offset = clamp(options.offset, 0, 0, Number.MAX_SAFE_INTEGER);
  const exts = (options.extensions ?? [])
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e !== '')
    .map((e) => (e.startsWith('.') ? e : '.' + e));
  const match = options.match?.trim().toLowerCase() || undefined;

  const found: { inputDir: number; abs: string; rel: string; size: number; mtime: Date }[] = [];
  let seen = 0;
  let entryLimitReached = false;
  let dirsBeyondMaxDepth = 0;
  let skippedLinks = 0;
  const underMissingIn: number[] = [];

  const walk = (index: number, root: string, dir: string, depth: number) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (entryLimitReached) return;
      if (++seen > INPUT_LIST_LIMITS.maxEntries) {
        entryLimitReached = true;
        return;
      }
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const p = join(dir, e.name);
      if (e.isSymbolicLink()) {
        skippedLinks++;
        continue;
      }
      if (e.isDirectory()) {
        if (depth + 1 > maxDepth) {
          dirsBeyondMaxDepth++;
          continue;
        }
        walk(index, root, p, depth + 1);
        continue;
      }
      if (!e.isFile()) continue;
      const lower = e.name.toLowerCase();
      if (exts.length > 0 && !exts.some((x) => lower.endsWith(x))) continue;
      if (match && !lower.includes(match)) continue;
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      found.push({
        inputDir: index,
        abs: p,
        rel: toSlash(relative(root, p)),
        size: st.size,
        mtime: st.mtime,
      });
    }
  };

  loc.inputDirs.forEach((root, index) => {
    if (entryLimitReached) return;
    const start = under ? resolve(root, under) : root;
    try {
      // under がリンクを通って外へ出るときは開かない
      if (!statSync(start).isDirectory() || !startsInside(start, root)) {
        underMissingIn.push(index);
        return;
      }
    } catch {
      underMissingIn.push(index);
      return;
    }
    walk(index, root, start, 0);
  });

  const page = found.slice(offset, offset + limit);
  const others = (index: number) => [
    ...loc.inputDirs.filter((_, i) => i !== index),
    ...loc.csdbDirs,
  ];
  return {
    inputDirs: loc.inputDirs,
    total: found.length,
    offset,
    files: page.map((f) => ({
      path: f.rel,
      inputDir: f.inputDir,
      argument: others(f.inputDir).some((b) => existsSync(join(b, f.rel))) ? f.abs : f.rel,
      size: f.size,
      modified: f.mtime.toISOString(),
    })),
    dirsBeyondMaxDepth,
    skippedLinks,
    entryLimitReached,
    underMissingIn,
  };
}

/** `under` の途中にリンクがあっても、置き場所の外へは出ない（実際のパスで比べる） */
function startsInside(start: string, root: string): boolean {
  let real: string;
  try {
    real = realpathSync(start);
  } catch {
    return false;
  }
  if (real === root) return true;
  const rel = relative(root, real);
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel);
}

function clamp(v: number | undefined, def: number, min: number, max: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : def;
  return Math.min(max, Math.max(min, n));
}
