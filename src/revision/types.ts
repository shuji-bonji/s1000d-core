/**
 * 作業中の版を始める操作（`startRevision`）の型。
 * 設計: s1000d-stack の docs/design/core-revision.md、DECISIONS D-33。
 */
import type { NodeLocation } from '../brex/types.js';
import type { KnownViolation } from '../issue-rules.js';
import type { IssueInfo } from '../types.js';
import type { XmlEngine } from '../xml/engine.js';

/** 作業中の版に書ける `issueType`。`new` は `001-00` から始めるときだけ */
export type RevisionIssueType = 'changed' | 'revised' | 'status' | 'new';

export interface StartRevisionOptions {
  /**
   * 作業中の版の `issueType`。必須（変更の種類は書き手が決める。D-33 の R-1）。
   * - `changed`: 変更があり、変更の印で示す
   * - `revised`: 改訂。変更の印を持たない
   * - `status`: 識別・状態部だけの更新
   * - `new`: `001-00` から始めるときだけ（仕様書の Chap 3.9.5.1 の Table 3 の書き方。既定 BREX の BREX-S1-00030 には違反する）
   */
  issueType: RevisionIssueType;
  /**
   * "unverified" を渡すと、`qualityAssurance` を `unverified` に戻す。
   * 変更して検証のやり直しが要るときに使う（仕様書の Chap 3.7 Para 2.3）。やり直しが要るかは、書き手が決める。
   * 省略すると、`qualityAssurance` を変えない（D-44 の RL-5）。
   */
  qualityAssurance?: 'unverified';
  engine?: XmlEngine;
}

export type RevisionRefusalReason =
  | 'xml-not-well-formed'
  /** 元の文字列の中で、要素の範囲を求められなかった */
  | 'ranges-unavailable'
  /** `issueInfo` か、状態の要素（`dmStatus`）が無い */
  | 'no-issue-info'
  /** 既に作業中の版（`issueInfo/@inWork` が "00" でない） */
  | 'already-in-work'
  /** `issueType` が `deleted` の版（復帰は扱わない） */
  | 'deleted-issue'
  /** `options.issueType` が受け付けられない */
  | 'issue-type-input-error'
  /** 取り除く `changeType="delete"` の要素（子孫を含む）の id を、残る部分の属性が指している */
  | 'id-referenced'
  /** `options.qualityAssurance` が受け付けられない（"unverified" だけを受け付ける） */
  | 'quality-assurance-input-error'
  /** `options.qualityAssurance` を渡したが、状態の要素に `qualityAssurance` が無い */
  | 'no-quality-assurance'
  /** `options.qualityAssurance` を渡したが、`qualityAssurance` が 2 つ以上ある（どれを戻すかを決められない） */
  | 'multiple-quality-assurance'
  /** 文字列を書き換えた結果が、DOM で同じ操作をした結果と合わない（適用しない） */
  | 'internal-mismatch';

export interface RevisionRefusal {
  reason: RevisionRefusalReason;
  message: string;
  location?: NodeLocation;
  /** `id-referenced` のとき、その id を指している属性を持つ要素 */
  referencedBy?: NodeLocation[];
}

export interface StartRevisionResult {
  /** 作業中の版を始めたか。false のとき、`xml` は渡された文字列のまま */
  started: boolean;
  xml: string;
  refusals: RevisionRefusal[];
  /** 元の版 */
  previous?: { issueInfo: IssueInfo; issueType?: string };
  /** 作業中の版（`issueNumber` は元のまま、`inWork` は "01"） */
  issueInfo?: IssueInfo;
  issueType?: RevisionIssueType;
  /** 作業中の版のファイル名（DM のときだけ。元のファイルは変えずに、この名前で書く） */
  fileName?: string;
  /** 結果に書かれている `qualityAssurance`（文書の順。1 つも無ければ項目が無い） */
  qualityAssurance?: QualityAssuranceState[];
  /** 取り除いた、前の版の変更の印 */
  removed: {
    /** 変更の印の属性（`changeType`・`changeMark`・`reasonForUpdateRefIds`）を取り除いた要素の数 */
    markedElements: number;
    /** タグだけを取り除いた `changeInline` の数（中身は残る） */
    changeInline: number;
    /** 取り除いた `reasonForUpdate` の数 */
    reasonForUpdate: number;
    /** 取り除いた、`changeType="delete"` の要素（元の文書の場所） */
    deletedElements: NodeLocation[];
  };
  notes: string[];
}

/** 足す `reasonForUpdate` 1 つ分 */
export interface ReasonForUpdateInput {
  /** `simplePara` の文 */
  text: string;
  /** 更新の理由の種類（urt01 … urt99）。値は補わない */
  updateReasonType: string;
  /** "1" なら、ハイライトの DM に載せる理由 */
  updateHighlight?: '0' | '1';
  /** `reasonForUpdate/@id`。省略すると、文書に無い値（rfu-0001 の形）を作る */
  id?: string;
}

export interface AddReasonForUpdateOptions {
  engine?: XmlEngine;
}

export type AddReasonRefusalReason =
  | 'xml-not-well-formed'
  /** 元の文字列の中で、要素の範囲を求められなかった */
  | 'ranges-unavailable'
  /** 状態の要素（`dmStatus`）が無い */
  | 'no-status-element'
  /** 発行済みの版（`issueInfo/@inWork` が "00"）。先に `startRevision` で作業中の版を始める */
  | 'released-issue'
  /** `reason` の形が受け付けられない（文が空、`updateReasonType`・`updateHighlight`・`id` の値） */
  | 'reason-input-error'
  /** `reason.id` が、文書に既にある */
  | 'id-duplicate'
  /** 文字列を書き換えた結果が、DOM で同じ操作をした結果と合わない（適用しない） */
  | 'internal-mismatch';

export interface AddReasonRefusal {
  reason: AddReasonRefusalReason;
  message: string;
}

export interface AddReasonForUpdateResult {
  /** 足したか。false のとき、`xml` は渡された文字列のまま */
  added: boolean;
  xml: string;
  refusals: AddReasonRefusal[];
  /** 足した `reasonForUpdate` */
  reasonForUpdate?: { id: string; updateReasonType: string; updateHighlight?: '0' | '1' };
  /** 断らずに足した結果が、対象の S1000D の版の決まりに違反すると分かっているもの（無ければ項目が無い） */
  knownViolations?: KnownViolation[];
  notes: string[];
}

// ---- 発行（releaseIssue） ----

/** `firstVerification`・`secondVerification` の `verificationType`（机上・実物・両方） */
export type VerificationType = 'tabtop' | 'onobject' | 'ttandoo';

/**
 * `qualityAssurance` に書く形。
 * - "unverified": 検証していない
 * - `{ first, second? }`: 1 回目（と 2 回目）の検証の方法
 * - "keep": 書かれているままにする
 */
export type QualityAssuranceInput =
  'unverified' | 'keep' | { first: VerificationType; second?: VerificationType };

/** 文書に書かれている `qualityAssurance` 1 つ分。値は書かれたまま返す */
export interface QualityAssuranceState {
  /** `unverified` がある */
  unverified: boolean;
  /** `firstVerification/@verificationType`（要素が無ければ項目が無い） */
  first?: string;
  /** `secondVerification/@verificationType`（要素が無ければ項目が無い） */
  second?: string;
}

/** 発行のときに `issueType` として受け取る値（`new` のまま始めた 001-NN を発行するときだけ） */
export type ReleaseIssueType = 'changed' | 'revised' | 'status';

export interface ReleaseIssueOptions {
  /** 発行日（YYYY-MM-DD）。必須。発行日の意味はプロジェクトが決めるので、実行した日で補わない（D-44 の RL-2） */
  issueDate: string;
  /** 発行する版の `qualityAssurance`。必須。変えないときは "keep" を渡す（D-44 の RL-4） */
  qualityAssurance: QualityAssuranceInput;
  /**
   * 発行する版の `issueType`。作業中の版が `new` で、発行後の `issueNumber` が 002 以降になるときだけ必須
   * （002 からは `new` にできない。Chap 3.9.5.1）。ほかのときに渡すと断る（D-44 の RL-3）。
   */
  issueType?: ReleaseIssueType;
  engine?: XmlEngine;
}

export type ReleaseRefusalReason =
  | 'xml-not-well-formed'
  /** 元の文字列の中で、要素の範囲を求められなかった */
  | 'ranges-unavailable'
  /** `issueInfo` か、状態の要素（`dmStatus`）が無い */
  | 'no-issue-info'
  /** 発行日の要素（`issueDate`）が無い */
  | 'no-issue-date'
  /** 既に発行済みの版（`issueInfo/@inWork` が "00"） */
  | 'not-in-work'
  /** `issueType` が `deleted`・`rinstate-*` の版（削除と復帰は扱わない） */
  | 'unsupported-issue-type'
  /** `options.issueDate` が無い、または実在する日付の YYYY-MM-DD でない */
  | 'issue-date-input-error'
  /** `options.issueType` が要るのに無い、要らないのに渡された、受け付けられない値。000-NN の `issueType` が `new` でないときも */
  | 'issue-type-input-error'
  /** `options.qualityAssurance` が無い、または受け付けられない形 */
  | 'quality-assurance-input-error'
  /** `qualityAssurance` を書き換える指定だが、状態の要素に `qualityAssurance` が無い */
  | 'no-quality-assurance'
  /** `qualityAssurance` が 2 つ以上あり、入力が "keep" でない（どれを書き換えるかを決められない） */
  | 'multiple-quality-assurance'
  /** 発行後の `issueNumber` が、対象の S1000D の版の XSD に書けない */
  | 'issue-number-overflow'
  /** 変更の印があり、`issueType` が、対象の S1000D の版で変更の印を持てる値でない（属性が無い場合を含む） */
  | 'change-marks-need-issue-type'
  /** 発行後の `issueNumber` が 002 以降で、`issueType` が `changed` 以外で、`reasonForUpdate` が 1 つも無い */
  | 'reason-for-update-missing'
  /** 文字列を書き換えた結果が、DOM で同じ操作をした結果と合わない（適用しない） */
  | 'internal-mismatch';

export interface ReleaseRefusal {
  reason: ReleaseRefusalReason;
  message: string;
}

export interface ReleaseIssueResult {
  /** 発行済みの版にしたか。false のとき、`xml` は渡された文字列のまま */
  released: boolean;
  xml: string;
  refusals: ReleaseRefusal[];
  /** 作業中の版 */
  previous?: { issueInfo: IssueInfo; issueType?: string };
  /** 発行済みの版（`issueNumber` は 1 つ上、`inWork` は "00"） */
  issueInfo?: IssueInfo;
  /** 発行済みの版の `issueType`（属性が無ければ項目が無い） */
  issueType?: string;
  /** 書いた発行日（YYYY-MM-DD） */
  issueDate?: string;
  /** 結果に書かれている `qualityAssurance`（文書の順） */
  qualityAssurance?: QualityAssuranceState[];
  /** 条件を選ぶのに使った S1000D の版（`xsi:noNamespaceSchemaLocation` から読んだ値。読めなければ項目が無い） */
  specIssue?: string;
  /** 発行済みの版のファイル名（DM のときだけ。作業中の版のファイルは変えずに、この名前で書く） */
  fileName?: string;
  /** 断らずに発行した結果が、対象の S1000D の版の決まりに違反すると分かっているもの（無ければ項目が無い） */
  knownViolations?: KnownViolation[];
  notes: string[];
}
