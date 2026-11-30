/**
 * 版（発行番号）と変更の印について、対象の S1000D の版ごとに違う条件と、発行番号の比べ方。
 *
 * 設計: s1000d-stack の docs/design/core-release-issue.md の「7. Issue 4.0・4.1・4.2 との違い」、DECISIONS D-44。
 * Issue: shuji-bonji/s1000d-stack#30（変更の印を持てる issueType）、#32（発行番号を数として比べる）。
 */
import { compareIssues, isIssueString } from './schema-location.js';
import type { IssueInfo } from './types.js';

export interface IssueRules {
  /** 変更の印を持てる `issueType`（その版の既定 BREX が、変更の印を許す値） */
  markableIssueTypes: readonly string[];
  /** XSD に書ける、いちばん大きい `issueNumber` */
  maxIssueNumber: number;
  /** この版の既定 BREX と XSD で確かめた条件か（Issue 4.0・4.1・4.2・7） */
  checked: boolean;
}

const ISSUE_4X: readonly string[] = ['changed', 'rinstate-changed'];
const ISSUE_7: readonly string[] = ['changed', 'rinstate-changed', 'status', 'rinstate-status'];

/**
 * 対象の S1000D の版（`xsi:noNamespaceSchemaLocation` から読んだ値）ごとの条件を返す。
 * - Issue 4.0〜4.2: 変更の印を持てるのは `changed`・`rinstate-changed`。`issueNumber` は 3 桁
 * - Issue 7: `status`・`rinstate-status` も持てる（BREX-S1-00032・00036）。`issueNumber` は 3〜5 桁
 * - Issue 5.0・6 と、版を読めない文書: 確かめていない。Issue 7 の条件を返し、`checked` を false にする
 */
export function issueRulesFor(specIssue: string | undefined): IssueRules {
  if (specIssue && isIssueString(specIssue) && compareIssues(specIssue, '4.2') <= 0) {
    return {
      markableIssueTypes: ISSUE_4X,
      maxIssueNumber: 999,
      checked: compareIssues(specIssue, '4.0') >= 0,
    };
  }
  return { markableIssueTypes: ISSUE_7, maxIssueNumber: 99999, checked: specIssue === '7' };
}

const asNumber = (s: string): number | undefined => (/^\d+$/.test(s) ? Number(s) : undefined);

/**
 * 2 つの版（発行番号と作業中番号）の前後を比べる。a が前なら負、同じなら 0、後なら正。
 * 数として比べるので、"999" は "1000" より前になる（文字列の順では逆になる）。
 * 版が無いもの（undefined）は、版があるものより前。数として読めない番号は、文字列の順で比べる。
 */
export function compareIssueInfo(a: IssueInfo | undefined, b: IssueInfo | undefined): number {
  if (!a || !b) return (a ? 1 : 0) - (b ? 1 : 0);
  const part = (x: string, y: string) => {
    const [nx, ny] = [asNumber(x), asNumber(y)];
    return nx !== undefined && ny !== undefined ? nx - ny : x < y ? -1 : x > y ? 1 : 0;
  };
  return part(a.issueNumber, b.issueNumber) || part(a.inWork, b.inWork);
}
