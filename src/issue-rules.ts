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

/**
 * 操作の結果が、対象の S1000D の版の決まりに違反すると分かっているもの。
 * 断らずに行った操作について、`notes` の文とは別に、結果の `knownViolations[]` に入れて知らせる。
 */
export interface KnownViolation {
  /** 違反の種類 */
  code: 'reason-for-update-on-issue-001';
  /** 決まりがある S1000D の版（文書の `xsi:noNamespaceSchemaLocation` から読んだ値） */
  specIssue: string;
  /** 決まりの出どころ */
  rule: string;
  /** 何が違反で、いつ解消するか */
  message: string;
}

/**
 * 発行番号が 001 の文書に `reasonForUpdate` があることが、対象の版の決まりに違反するかを返す
 * （shuji-bonji/s1000d-stack#31）。
 * - Issue 4.0 系（4.0・4.0.1・4.0.2）: 発行番号が 001 なら、作業中の版でも違反（仕様書の Chap 3.9.5.2.1.1 Para 2.1 と、既定 BREX）
 * - Issue 4.1: 001-00（発行済みの版）だけが違反（既定 BREX）
 * - Issue 4.2 以降: 決まりが無い
 * `reasonForUpdate` があるかどうかは、呼ぶ側が確かめる。違反でなければ undefined。
 */
export function reasonForUpdateOnIssue001(
  specIssue: string | undefined,
  issueInfo: IssueInfo | undefined,
): KnownViolation | undefined {
  if (!specIssue || !isIssueString(specIssue) || !issueInfo) return undefined;
  if (asNumber(issueInfo.issueNumber) !== 1) return undefined;
  if (compareIssues(specIssue, '4.0') < 0 || compareIssues(specIssue, '4.2') >= 0) return undefined;
  const version = `${issueInfo.issueNumber}-${issueInfo.inWork}`;
  if (compareIssues(specIssue, '4.1') < 0) {
    return {
      code: 'reason-for-update-on-issue-001',
      specIssue,
      rule: 'S1000D Issue 4.0, Chap 3.9.5.2.1.1 Para 2.1, and the rule of the Issue 4.0 default BREX that cites it (the rule has no identifier in Issue 4.0)',
      message: `VIOLATION of S1000D Issue ${specIssue}: this document is issue ${version} and has a reasonForUpdate. In Issue 4.0, a data module whose issueNumber is 001 must not have a reasonForUpdate, in-work issues included, and the default BREX of Issue 4.0 reports it. The operation was done anyway, because in Issue 4.0 change markup cannot be added to an issue 001-NN without a reason. The violation ends when the issue is released as 002-00. Tell the user; do not present this document as free of violations.`,
    };
  }
  if (issueInfo.inWork !== '00') return undefined;
  return {
    code: 'reason-for-update-on-issue-001',
    specIssue,
    rule: 'the rule of the S1000D Issue 4.1 default BREX that cites Chap 3.9.5.2.1.1 Para 2.1.1 (the rule has no identifier in Issue 4.1)',
    message: `VIOLATION of the default BREX of S1000D Issue ${specIssue}: this document is the released issue ${version} and has a reasonForUpdate. In Issue 4.1, a reasonForUpdate must not be used on issue 001 unless the issue is in work. Remove the reasonForUpdate elements before releasing issue 001, or tell the user that the released issue violates this rule.`,
  };
}
