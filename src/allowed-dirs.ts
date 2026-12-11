/**
 * ツールの引数で読み書きしてよいフォルダー（S1000D_ALLOWED_DIRS、設定ファイルの allowedDirs）。
 *
 * 指定があるとき、ツールの引数で受け取ったパス（path・csdbDirs・reportPath など）は、シンボリックリンクを解いた
 * 実際のパスが、許可したフォルダー（これも実際のパス）と同じか、その下にあるときだけ読み書きする。
 * まだ無いパス（これから書くファイル・作るフォルダー）は、存在する最も近い親の実際のパスに、残りをつないで確かめる。
 * 指定が無いときは制限しない（今までどおり）。
 *
 * 環境変数・設定ファイルに書かれたパス（S1000D_CSDB_DIR・S1000D_SPEC_DIR など）は確かめない。サーバーを起動した人が
 * 書いた値であり、ツールの引数（LLM が渡す値）とは扱いを分ける。pdf-writer-mcp の PDF_WRITER_ALLOWED_DIRS と同じ考え方。
 *
 * 対象外: 確かめてから読み書きするまでの間にリンクの先を差し替えること（同じマシンで別のプロセスを動かせる相手）。
 */
import { existsSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  ALLOWED_DIRS_ENV,
  resolveStackConfig,
  type ResolveStackConfigOptions,
  type ResolvedStackConfig,
  type StackConfigSource,
} from './stack-config.js';

export { ALLOWED_DIRS_ENV };

export interface AllowedDirs {
  /** 指定があるか（あれば制限する。使える項目が 0 件なら、すべて断る） */
  enabled: boolean;
  /** 使える項目（実際のパス） */
  dirs: string[];
  /** 使えない項目（相対パス・存在しない・フォルダーでない）。書かれたまま */
  ignored: string[];
  source?: StackConfigSource;
}

/** 設定から、許可したフォルダーを決める */
export function allowedDirsFromConfig(
  config: Pick<ResolvedStackConfig, 'allowedDirs' | 'allowedDirsSource'>,
): AllowedDirs {
  if (config.allowedDirs === undefined)
    return { enabled: false, dirs: [], ignored: [], source: undefined };
  const dirs: string[] = [];
  const ignored: string[] = [];
  for (const d of config.allowedDirs) {
    try {
      if (!isAbsolute(d) || !statSync(d).isDirectory()) {
        ignored.push(d);
        continue;
      }
      const real = realpathSync(d);
      if (!dirs.includes(real)) dirs.push(real);
    } catch {
      ignored.push(d);
    }
  }
  return { enabled: true, dirs, ignored, source: config.allowedDirsSource };
}

/** 環境変数 → 設定ファイルの順に読む。呼ぶたびに読み直す（設定ファイルを直したら再起動なしで効く） */
export function resolveAllowedDirs(options: ResolveStackConfigOptions = {}): AllowedDirs {
  return allowedDirsFromConfig(resolveStackConfig(options));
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

/** パスが許可したフォルダーの中か。制限しないときは常に true */
export function isPathAllowed(p: string, allowed: AllowedDirs): boolean {
  if (!allowed.enabled) return true;
  const real = realLocation(p);
  return allowed.dirs.some((d) => isWithin(real, d));
}

/** 許可したフォルダーの外のパスを渡されたときの誤り。message・各項目にリンクの先のパスは入れない */
export class OutsideAllowedDirsError extends Error {
  readonly reason = 'OUTSIDE_ALLOWED_DIRS';
  constructor(
    /** 引数の名前（`path`、`csdbDirs`、`reportPath` など。配列の要素は `csdbDirs/0` の形） */
    readonly argument: string,
    /** 渡された文字列のまま */
    readonly path: string,
    /** 使える項目（実際のパス） */
    readonly allowedDirs: string[],
  ) {
    super(
      `${argument} "${path}" is outside the folders this server may read or write. ` +
        `This server is started with ${ALLOWED_DIRS_ENV} (or "allowedDirs" in the config file) and only uses files inside: ` +
        (allowedDirs.length > 0 ? allowedDirs.join(', ') : '(no usable folder is set)') +
        '. Use a path inside one of them, or ask the user to add the folder.',
    );
    this.name = 'OutsideAllowedDirsError';
  }
}

/**
 * 引数のパスを確かめる。外なら OutsideAllowedDirsError を投げる（読む・書く・フォルダーを作るより前に呼ぶ）。
 * `allowed` を省くと、その場で設定を読む
 */
export function assertPathAllowed(
  p: string,
  argument: string,
  allowed: AllowedDirs = resolveAllowedDirs(),
): void {
  if (!isPathAllowed(p, allowed)) throw new OutsideAllowedDirsError(argument, p, allowed.dirs);
}

/** 起動時に標準エラーへ書く 1 行（制限しているか、どこを許可したか、使わなかった項目） */
export function allowedDirsStartupNote(allowed: AllowedDirs = resolveAllowedDirs()): string {
  if (!allowed.enabled)
    return `${ALLOWED_DIRS_ENV} is not set: paths given in tool arguments are not restricted to any folder.`;
  const where = allowed.source === 'config' ? '"allowedDirs" in the config file' : ALLOWED_DIRS_ENV;
  const ignored =
    allowed.ignored.length > 0
      ? ` Ignored (not an absolute path to an existing folder): ${allowed.ignored.join(', ')}.`
      : '';
  return allowed.dirs.length > 0
    ? `Paths given in tool arguments are restricted to (${where}): ${allowed.dirs.join(', ')}.${ignored}`
    : `${where} has no usable folder: every path given in a tool argument is refused.${ignored}`;
}
