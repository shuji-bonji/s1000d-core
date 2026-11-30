/**
 * BREX の所在を解決する。
 *
 * 利用者（MCP のツール引数）は BREX を次のどれかで指定する。
 * - ファイルのパス（`.xml`）
 * - DMC（`DMC-` 付きでも無しでも）。渡されたフォルダー群から探す
 * - 省略。配布物の既定 BREX（`DMC-S1000D-*-04-10-0301-00A-022A-D`）をフォルダー群から探す
 *
 * s1000d-brex-mcp と s1000d-verify-mcp が同じ探索をするために core に置く（ROADMAP 段階 2 の作業 1）。
 * 環境変数（`S1000D_SPEC_DIR` など）の解釈は MCP 側の責務で、ここはフォルダーの配列だけを受け取る。
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createDirectoryBrexResolver, listDataModules } from '../csdb.js';
import { isDefaultBrexDmc, parseDmc, sameDmc } from '../dmc.js';
import { compareIssues, isIssueString, sameBaseIssue } from '../schema-location.js';
import type { DmCode } from '../types.js';
import type { XmlEngine } from '../xml/engine.js';
import { defaultXmlEngine } from '../xml/xmldom-fontoxpath.js';
import { readBrex } from './read.js';
import type { BrexDocument } from './types.js';

export { isDefaultBrexDmc };

export interface FoundBrex {
  path: string;
  brex: BrexDocument;
}

/** 発行番号と作業中の番号を、大小を比べられる 1 つの数にする（読めなければ -1） */
function issueOrder(brex: BrexDocument): number {
  const i = brex.issueInfo;
  if (!i) return -1;
  const n = Number(i.issueNumber);
  const w = Number(i.inWork);
  if (!Number.isFinite(n) || !Number.isFinite(w)) return -1;
  return n * 100 + w;
}

export interface FindDefaultBrexOptions {
  /**
   * 対象の文書の S1000D の版（"7"、"4.2"、"4.1.A"）。渡すと、その版の既定 BREX だけを返す（shuji-bonji/s1000d-stack#34）。
   * 版は、既定 BREX のデータモジュール自身の `S1000D_<版>`（`BrexDocument.specIssue`）と、パッチを外した元の版で比べる。
   * 版の違う既定 BREX しか無ければ undefined。版を読めない既定 BREX は、版の合うものが無いときだけ返す。
   * 省くと、版を見ない（これまでと同じ）
   */
  issue?: string;
}

/**
 * フォルダー群の中の既定 BREX を、すべて読んで返す（見つかった順）。
 * 版の違う配布物を並べて置いたフォルダーでは、版ごとの既定 BREX が入る。同じ DMC の発行番号違いも、すべて入る。
 * `FoundBrex.brex.specIssue` が、その既定 BREX の S1000D の版。
 */
export function findDefaultBrexes(
  dirs: string[],
  engine: XmlEngine = defaultXmlEngine,
): FoundBrex[] {
  return readDefaultBrexes(dirs, engine).map(({ path, brex }) => ({ path, brex }));
}

/** 中身の DMC がファイル名と一致し、自分自身を参照しているか（既定 BREX の性質。データ辞書の見本は当てはまらない） */
function isProper(f: FoundBrex & { fileDmc: DmCode }): boolean {
  return (
    sameDmc(f.brex.dmCode, f.fileDmc) &&
    f.brex.brexDmRef !== undefined &&
    sameDmc(f.brex.brexDmRef.dmCode, f.brex.dmCode)
  );
}

/** `findDefaultBrexes` の中身。ファイル名の DMC（中身の DMC と食い違うことがある）も返す */
function readDefaultBrexes(dirs: string[], engine: XmlEngine): (FoundBrex & { fileDmc: DmCode })[] {
  const out: (FoundBrex & { fileDmc: DmCode })[] = [];
  for (const e of listDataModules(dirs)) {
    if (!isDefaultBrexDmc(e.name.dmCode) || e.name.issueInfo === undefined) continue;
    let r;
    try {
      r = readBrex(readFileSync(e.path, 'utf8'), engine);
    } catch {
      continue;
    }
    if (r.ok) out.push({ path: e.path, brex: r.value, fileDmc: e.name.dmCode });
  }
  return out;
}

/**
 * フォルダー群の中から既定 BREX を探す。無ければ undefined。
 *
 * 配布物のデータ辞書には、ファイル名と中身の DMC が一致しない見本がある。
 * 中身の DMC がファイル名と一致し、かつ自分自身を参照しているもの（既定 BREX の性質。Chap 4.10.3）を優先し、
 * 無ければ最初に読めたものを返す。
 *
 * 同じ DMC の既定 BREX が、版を変えて複数あることがある（Issue 4.2 の配布物は、元の `001-00` と
 * Patch 4.2.B の `002-00` を持つ）。そのときは、発行番号（同じなら作業中の番号）がいちばん大きいものを返す。
 * `brexDmRef` をたどる側（`createBrexResolver`）が使う版と、そろえるためである。
 *
 * DMC の違う既定 BREX（S1000D の版の違う配布物を並べて置いたとき）の間では、`options.issue` を渡せば、
 * その版の既定 BREX を選ぶ。渡さなければ比べず、先に見つかった DMC のものを返す（文書の版が決まっているときは、
 * 必ず渡す。渡さないと、Issue 7 の文書に Issue 4.0 の既定 BREX を返すことがある）。
 */
export function findDefaultBrex(
  dirs: string[],
  engine: XmlEngine = defaultXmlEngine,
  options: FindDefaultBrexOptions = {},
): FoundBrex | undefined {
  let all = readDefaultBrexes(dirs, engine);
  const wanted = options.issue;
  if (wanted !== undefined) {
    const matching = all.filter(
      (f) => f.brex.specIssue !== undefined && sameBaseIssue(f.brex.specIssue, wanted),
    );
    // 版の合うものが無ければ、版を読めないものだけを候補に残す（版の違うと分かっているものは返さない）
    all = matching.length > 0 ? matching : all.filter((f) => f.brex.specIssue === undefined);
    // 元の版が同じ既定 BREX が、DMC を変えて複数あるとき（Issue 4.0 の Patch 4.0.1 と Patch 4.0.2）は、
    // 文書の版と同じ版を宣言したものがある DMC を先にする。データ辞書の見本（ファイル名と中身の DMC が違う）は、
    // この判断に使わない
    const exact = all.find(
      (f) =>
        isProper(f) &&
        f.brex.specIssue !== undefined &&
        isIssueString(f.brex.specIssue) &&
        isIssueString(wanted) &&
        compareIssues(f.brex.specIssue, wanted) === 0,
    );
    if (exact) all = all.filter((f) => !isProper(f) || sameDmc(f.brex.dmCode, exact.brex.dmCode));
  }
  let best: FoundBrex | undefined;
  let fallback: FoundBrex | undefined;
  for (const f of all) {
    if (isProper(f)) {
      if (!best) best = { path: f.path, brex: f.brex };
      else if (
        sameDmc(best.brex.dmCode, f.brex.dmCode) &&
        issueOrder(f.brex) > issueOrder(best.brex)
      )
        best = { path: f.path, brex: f.brex };
      continue;
    }
    fallback ??= { path: f.path, brex: f.brex };
  }
  return best ?? fallback;
}

export interface LocatedBrex {
  brex: BrexDocument;
  /** どう見つけたか: ファイルのパス / DMC で探索 / 既定 BREX */
  source: 'file' | 'dmc' | 'default';
  path?: string;
}

export type BrexLocateReason =
  /** 指定が無く、既定 BREX もフォルダー群に無い */
  | 'default-not-found'
  /** パスのファイルが無い */
  | 'file-not-found'
  /** 読めたが BREX データモジュールではない */
  | 'not-brex'
  /** パスでも DMC でもない */
  | 'invalid-spec'
  /** DMC に一致する BREX がフォルダー群に無い */
  | 'dmc-not-found';

export class BrexLocateError extends Error {
  constructor(
    public readonly reason: BrexLocateReason,
    message: string,
    /** 探したフォルダー */
    public readonly searched: string[],
  ) {
    super(message);
    this.name = 'BrexLocateError';
  }
}

export interface LocateBrexOptions {
  /** 探すフォルダー（優先順）。既定 BREX もここから探す */
  dirs: string[];
  engine?: XmlEngine;
}

/**
 * 指定（パス・DMC・省略）から BREX を 1 つ決める。見つからなければ BrexLocateError を投げる。
 * 呼び出し側（MCP）は `reason` を見て、環境変数の設定方法などの案内を付け足す。
 */
export async function locateBrex(
  spec: string | undefined,
  options: LocateBrexOptions,
): Promise<LocatedBrex> {
  const engine = options.engine ?? defaultXmlEngine;
  const dirs = options.dirs.filter((d) => {
    try {
      return statSync(d).isDirectory();
    } catch {
      return false;
    }
  });

  if (spec === undefined || spec.trim() === '') {
    const d = findDefaultBrex(dirs, engine);
    if (!d) {
      throw new BrexLocateError(
        'default-not-found',
        `No BREX specified and no S1000D default BREX (DMC-S1000D-*-04-10-0301-00A-022A-D) found in: ${dirs.join(', ') || '(no folders)'}`,
        dirs,
      );
    }
    return { brex: d.brex, source: 'default', path: d.path };
  }

  const trimmed = spec.trim();
  if (/\.xml$/i.test(trimmed) || existsSync(trimmed)) {
    if (!existsSync(trimmed)) {
      throw new BrexLocateError('file-not-found', `BREX file not found: ${trimmed}`, dirs);
    }
    const r = readBrex(readFileSync(trimmed, 'utf8'), engine);
    if (!r.ok) {
      throw new BrexLocateError(
        'not-brex',
        `Not a BREX data module (${trimmed}): ${r.error}`,
        dirs,
      );
    }
    return { brex: r.value, source: 'file', path: trimmed };
  }

  const dmc = parseDmc(trimmed);
  if (!dmc.ok) {
    throw new BrexLocateError(
      'invalid-spec',
      `BREX must be given as a file path or a DMC: ${dmc.error}`,
      dirs,
    );
  }
  const brex = await createDirectoryBrexResolver(dirs, engine)({ dmCode: dmc.value });
  if (!brex) {
    throw new BrexLocateError(
      'dmc-not-found',
      `BREX ${trimmed} was not found in: ${dirs.join(', ') || '(no folders)'}`,
      dirs,
    );
  }
  return { brex, source: 'dmc' };
}
