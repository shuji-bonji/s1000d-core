/**
 * 検証状態（`VerificationStatus`）。
 *
 * s1000d-verify-mcp と s1000d-reader-mcp が同じ形で返すために core に置く（D-17、D-18）。
 * reader はすべての応答にこれを含め、「どこまで確認済みか」を LLM と利用者に伝える。
 * S1000D 準拠を 1 つの真偽値で表す項目は意図的に置かない（nonContextRules と人が読むビジネスルール文書が残るため）。
 */
import type { CommentCode } from '../comment/types.js';
import type { DdnCode, DmlCode } from '../dml/types.js';
import type { DmCode, IssueInfo, PmCode, ScormContentPackageCode, UpdateCode } from '../types.js';
import type { MissingIssue } from './schemas.js';

export type SchemaState =
  /** XSD を見つけて検証し、違反が 0 */
  | 'valid'
  /** 違反が 1 つ以上 */
  | 'invalid'
  /**
   * 文書の版の XSD が見つからず、検証していない（S1000D_SPEC_DIR 未設定、xml_schema_flat 無し、schemaLocation 無し、
   * 文書の版と違う版の XSD しか無い）。版が違うときは `missingIssue` に足りない版が入る
   */
  | 'schema-not-found'
  /** 検証を省いた */
  | 'not-run';

export type BrexState =
  /** すべての層で違反 0、評価できなかったルール 0、未解決の BREX 0 */
  | 'passed'
  /** 違反が 1 つ以上 */
  | 'violations'
  /** 違反は 0 だが、未解決の BREX か評価できなかったルールがある */
  | 'incomplete'
  /** BREX の工程を省いた、または照合した層が 0 件（brexDmRef が無く、層も渡されていない）。`reason` に理由 */
  | 'not-run';

export type ReferencesState = 'resolved' | 'unresolved' | 'not-run';

export interface VerificationStatus {
  target: {
    dmCode?: DmCode;
    /** ルートが pm のとき（dmCode は付かない） */
    pmCode?: PmCode;
    /** ルートが comment のとき（dmCode は付かない） */
    commentCode?: CommentCode;
    /** ルートが dml のとき */
    dmlCode?: DmlCode;
    /** ルートが ddn のとき */
    ddnCode?: DdnCode;
    /** ルートが dataUpdateFile（UPF）のとき */
    updateCode?: UpdateCode;
    /** ルートが icnMetadataFile（IMF）のとき。`imfCode/@imfIdentIcn` の文字列のまま */
    imfCode?: string;
    /** ルートが scormContentPackage のとき */
    scormContentPackageCode?: ScormContentPackageCode;
    /** 対象の発行番号（識別の `issueInfo`）。comment と ddn の識別には無い */
    issueInfo?: IssueInfo;
    /** スキーマ名（descript / proced など） */
    schemaName?: string;
    /** schemaLocation から推定した S1000D の版 */
    issue?: string;
    path?: string;
  };
  wellFormed: boolean;
  schema: {
    state: SchemaState;
    /** 検証に使った XSD の版（brex.xsd から読んだもの） */
    issue?: string;
    xsdPath?: string;
    errorCount?: number;
    /** 実装名と版（例: "libxml2-wasm 0.7.2"） */
    validator?: string;
    /** schema-not-found / not-run の理由 */
    reason?: string;
    /**
     * schema-not-found の理由が版の食い違い（`issue-mismatch`）で、文書の版が読めたときだけ付く。
     * `needed` の版の配布物（XSD）を置けば検証できる
     */
    missingIssue?: MissingIssue;
    /**
     * valid / invalid で、文書の版と XSD の版を比べられないまま検証したときだけ付く（`locateXsd` の `issueNotCompared`）。
     * 付いているとき、使った XSD が文書の版のものかどうかは確かめられていない
     */
    issueNotCompared?: 'document' | 'schema' | 'both';
  };
  brex: {
    state: BrexState;
    layers: number;
    violationCount: number;
    /** 見つからなかった BREX の DMC */
    unresolved: string[];
    /** nonContextRules の数（人が確認する項目） */
    manualChecks: number;
    /** XPath を評価できなかったルールの数 */
    skippedRules: number;
    reason?: string;
    /**
     * 照合した層の中に、S1000D の既定 BREX があるか。照合を行ったとき（`not-run` 以外）に付く。
     * false のとき、既定 BREX の決まりには照合していない。`passed` は、照合した層に違反が無いことだけを表す
     */
    defaultBrexReached?: boolean;
    /**
     * 連鎖の中の既定 BREX の版が、文書の版と違ったので、その層に照合しなかったときだけ付く
     * （shuji-bonji/s1000d-stack#34）。`needed` は文書の版、`found` は連鎖がつながっていた既定 BREX の版。
     * 違反がほかに無ければ、`state` は `incomplete` になる
     */
    missingIssue?: MissingIssue;
    /** `missingIssue` があるとき、連鎖がつながっていた既定 BREX の DMC */
    mismatchedDefaultBrex?: string;
    /**
     * 連鎖をたどって照合した層ごとに、どの発行番号の BREX を使ったか（shuji-bonji/s1000d-stack#37）。
     * 文書に近い層から順に並ぶ。発行番号は `004-00` の形（`issueNumber`-`inWork`）。
     * `brexDmRef` に発行番号があれば、その版の BREX で照合する。`state` は、ここに書かれた版に照合した結果である
     */
    layerIssues?: BrexLayerIssue[];
    /**
     * `state` が `not-run` で、文書に `brexDmRef` が無かったときだけ付く（shuji-bonji/s1000d-stack#39）。
     * `optional` は IMF（XSD が省略を認めている）、`not-in-schema` は Issue 4.0 系の DM 以外（置く場所が無い）、
     * `missing` はそれ以外（XSD が求めている）。`optional` と `not-in-schema` は、無いことが誤りではない
     */
    noBrexDmRef?: 'optional' | 'not-in-schema' | 'missing';
  };
  references: {
    /** `unresolvedCount` が 1 以上なら `unresolved`。仕様書への dmRef だけが見つからないときは `resolved` */
    state: ReferencesState;
    checked: number;
    /** 参照先が見つからなかった参照の数。仕様書（モデル識別コード `S1000D`）への dmRef は含めない */
    unresolvedCount: number;
    /** 仕様書（モデル識別コード `S1000D`）への dmRef で、参照先が見つからなかったものの数。1 件以上のときだけ付く */
    specificationReferences?: number;
    reason?: string;
  };
  /** ISO 8601、実行環境のオフセット付き（例: 2026-10-24T23:50:00+09:00） */
  checkedAt: string;
}

/** 照合した BREX の 1 層を、どの発行番号で選んだか（`VerificationStatus.brex.layerIssues`） */
export interface BrexLayerIssue {
  /** BREX の DMC */
  brex: string;
  /** `brexDmRef` に書かれていた発行番号。書かれていなければ付かない */
  requested?: string;
  /** 照合に使った BREX の発行番号 */
  used?: string;
  /** `requested` の版が見つからず、別の版（発行番号のいちばん大きいもの）で照合したときだけ true */
  requestedNotFound?: true;
  /** `used` より発行番号の大きい版が CSDB にあるとき、その中でいちばん大きいもの */
  newerIssue?: string;
  /** `used` が作業中の版（`inWork` が `00` でない）のときだけ true */
  inWork?: true;
}
