/**
 * `xsi:noNamespaceSchemaLocation` の値から、S1000D の版とスキーマ名（データモジュールの種類）を推定する。
 *
 * 実測した値の形:
 * - Issue 7:   `http://www.s1000d.org/S1000D_7/xml_schema_flat/descript.xsd`
 * - Issue 4.2: `http://www.s1000d.org/S1000D_4-2/xml_schema_flat/brex.xsd`（仕様書の例）
 * - Patch 4.0.2: `http://www.s1000d.org/S1000D_4-0-2/xml_schema_flat/brex.xsd`（数字のパッチ。Issue 4.0 まで）
 * - Patch 4.1.A: `http://www.s1000d.org/S1000D_4-1-A/xml_schema_flat/brex.xsd`（英字のパッチ。Issue 4.1 から）
 *
 * URL でなくローカルのパスが書かれていることもあるため、末尾のファイル名と `S1000D_<版>` の区画だけを見る。
 */

export interface SchemaLocationInfo {
  /** スキーマのファイル名から拡張子を除いたもの（brex / descript / proced / pm など） */
  schemaName?: string;
  /** `S1000D_7` → "7"、`S1000D_4-2` → "4.2"、`S1000D_4-1-A` → "4.1.A"。見つからなければ undefined */
  issue?: string;
}

export function parseSchemaLocation(location: string | undefined | null): SchemaLocationInfo {
  if (!location) return {};
  const value = location.trim();
  const info: SchemaLocationInfo = {};
  const file = /([A-Za-z0-9_-]+)\.xsd$/i.exec(value);
  if (file) info.schemaName = file[1].toLowerCase();
  const issue = ISSUE_IN_PATH_RE.exec(value);
  if (issue) info.issue = issueFromPathSegment(issue[1]);
  return info;
}

/**
 * パスや URL の中の `S1000D_<版>` の区画。数字をハイフンで区切ったものに、英字 1 字のパッチ（`-A`）が続いてもよい。
 * 英字は、区画がそこで終わるとき（次が `/`・`\`、または文字列の終わり）だけパッチとして読む。
 * `S1000D_4-1-D_Bike-Samples` のようなフォルダー名の `-D` は、パッチとして読まない。
 */
export const ISSUE_IN_PATH_RE = /S1000D_(\d+(?:-\d+)*(?:-[A-Za-z](?=[/\\]|$))?)/i;

/** `S1000D_<版>` の区画の中身（"4-1-A"）を、版の書き方（"4.1.A"）にする。パッチの英字は大文字にそろえる */
export function issueFromPathSegment(segment: string): string {
  return segment.replace(/-/g, '.').toUpperCase();
}

/** 作る側（`buildDataModule`・`buildComment`）が、版の指定が無いときに使う S1000D の版 */
export const DEFAULT_BUILD_ISSUE = '7';

const ISSUE_RE = /^\d+(\.\d+)*(\.[A-Z])?$/;

/**
 * 版の書き方として読めるか（"7"、"4.2"、"4.0.1"、"4.1.A" など）。
 * 数字をピリオドで区切ったもので、最後に英大文字 1 字のパッチ（".A"）が付いてもよい。
 * パッチは、Issue 4.0 までは 3 番目の数字（4.0.1・4.0.2）、Issue 4.1 からは英字（4.1.A）で表される。
 */
export function isIssueString(value: unknown): value is string {
  return typeof value === 'string' && ISSUE_RE.test(value);
}

/**
 * 版とスキーマ名から、`xsi:noNamespaceSchemaLocation` に書く URL を作る（`parseSchemaLocation` の逆）。
 * "7" → `http://www.s1000d.org/S1000D_7/xml_schema_flat/descript.xsd`、
 * "4.2" → `http://www.s1000d.org/S1000D_4-2/xml_schema_flat/descript.xsd`、
 * "4.1.A" → `http://www.s1000d.org/S1000D_4-1-A/xml_schema_flat/descript.xsd`。
 * 版の書き方として読めないときは RangeError を投げる。その版の XSD があるかどうかは見ない。
 */
export function buildSchemaLocation(
  schemaName: string,
  issue: string = DEFAULT_BUILD_ISSUE,
): string {
  if (!isIssueString(issue))
    throw new RangeError(
      `issue must look like "7", "4.2" or "4.1.A" (digits separated by ".", optionally followed by one upper-case patch letter): ${String(issue)}`,
    );
  return `http://www.s1000d.org/S1000D_${issue.replace(/\./g, '-')}/xml_schema_flat/${schemaName}.xsd`;
}

/** 版を、数字の部分とパッチの英字に分ける（"4.1.A" → [4, 1] と "A"、"4.0.2" → [4, 0, 2] と ""） */
function splitIssue(issue: string): { numbers: number[]; patch: string } {
  const parts = issue.split('.');
  const patch = /^[A-Z]$/.test(parts[parts.length - 1]!) ? parts.pop()! : '';
  return { numbers: parts.map(Number), patch };
}

/**
 * 2 つの版の前後を比べる（"4.0" < "4.0.1" < "4.1" < "4.1.A" < "4.1.B" < "4.2" < "5.0" < "6" < "6.A" < "7"）。
 * a が前なら負、同じなら 0、後なら正。
 * - 先に数字の部分を、区切りごとに数として比べる。足りない区切りは 0 とみなす（"4" と "4.0" は同じ）。
 * - 数字の部分が同じなら、パッチの英字で比べる。英字の無い版が前、英字どうしはアルファベットの順
 *   （"6.A" と "6.0.A" は同じ）。
 * 版の書き方として読めないものを渡したときは RangeError。
 */
export function compareIssues(a: string, b: string): number {
  if (!isIssueString(a) || !isIssueString(b))
    throw new RangeError(`issue must look like "7", "4.2" or "4.1.A": ${String(a)}, ${String(b)}`);
  const x = splitIssue(a);
  const y = splitIssue(b);
  for (let i = 0; i < Math.max(x.numbers.length, y.numbers.length); i++) {
    const d = (x.numbers[i] ?? 0) - (y.numbers[i] ?? 0);
    if (d !== 0) return d;
  }
  return x.patch === y.patch ? 0 : x.patch < y.patch ? -1 : 1;
}

/**
 * パッチの版から、元の版を返す（"4.1.A" → "4.1"、"4.0.2" → "4.0"）。パッチでなければ undefined。
 * 英字の付いた版と、数字が 3 つ以上ある版をパッチとみなす（配布物で確かめた範囲: 4.0.1・4.0.2・4.1.A）。
 */
export function baseIssueOfPatch(issue: string): string | undefined {
  if (!isIssueString(issue)) return undefined;
  const { numbers, patch } = splitIssue(issue);
  if (patch) return numbers.join('.');
  return numbers.length >= 3 ? numbers.slice(0, 2).join('.') : undefined;
}

/**
 * 2 つの版が、パッチを外した元の版で同じか（"4.1" と "4.1.A"、"4.0" と "4.0.2"、"4.0.1" と "4.0.2" は同じ。
 * "4.1" と "4.2" は違う）。既定 BREX の版と文書の版を比べるのに使う: 既定 BREX のデータモジュールは、
 * パッチの版を宣言していることがあり（Issue 4.0 の配布物には `S1000D_4-0` を宣言する既定 BREX が無く、
 * Issue 4.1 の最新の既定 BREX は `S1000D_4-1-A` を宣言する）、パッチの単位では文書と一致しない。
 * 版の書き方として読めないものは、文字列が同じときだけ同じ。
 */
export function sameBaseIssue(a: string, b: string): boolean {
  if (!isIssueString(a) || !isIssueString(b)) return a === b;
  return compareIssues(baseIssueOfPatch(a) ?? a, baseIssueOfPatch(b) ?? b) === 0;
}
