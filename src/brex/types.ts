/**
 * BREX（Business Rules Exchange）データモジュールの読み取り結果と、照合結果の型。
 *
 * 根拠: S1000D Issue 7 Chap 4.10.2（BREX data module）、4.10.2.1〜4.10.2.4、4.10.3、7.9。
 * 要素名・属性名は仕様書の名前に合わせる。
 */
import type { CommentCode } from '../comment/types.js';
import type { DdnCode, DmlCode } from '../dml/types.js';
import type {
  DmCode,
  DmRef,
  IssueInfo,
  PmCode,
  ScormContentPackageCode,
  UpdateCode,
} from '../types.js';

/** `objectPath/@allowedObjectFlag`: 0 = 使ってはならない、1 = 必ず含める、2 = 任意 */
export type AllowedObjectFlag = '0' | '1' | '2';

/** `objectValue/@valueForm` */
export type ValueForm = 'single' | 'range' | 'pattern';

/** `objectValue/@valueTailoring`（既定は closed） */
export type ValueTailoring = 'restrictable' | 'lexical' | 'closed';

export interface BrexObjectValue {
  valueForm: ValueForm;
  /** `@valueAllowed`。無いときは undefined（説明だけの objectValue） */
  valueAllowed?: string;
  valueTailoring: ValueTailoring;
  /** 要素の本文（値の意味の説明） */
  description: string;
}

/** `structureObjectRule` 1 件 */
export interface BrexStructureRule {
  kind: 'structure';
  /** `brDecisionRef/@brDecisionIdentNumber`（既定 BREX では BREX-S1-NNNNN） */
  ruleId?: string;
  /** `@id` */
  id?: string;
  objectPath: string;
  allowedObjectFlag: AllowedObjectFlag;
  /** 人が読む説明（`objectUse` の文字列） */
  objectUse: string;
  objectValues: BrexObjectValue[];
  /** `@brSeverityLevel`（無ければ brex/@defaultBrSeverityLevel を使う） */
  brSeverityLevel?: string;
  /** 所属する `contextRules/@rulesContext`。共通ルールなら undefined */
  rulesContext?: string;
}

/** `notationRule` 1 件 */
export interface BrexNotationRule {
  kind: 'notation';
  ruleId?: string;
  id?: string;
  notationName: string;
  /** 0 = その文脈では禁止、1 = 許可。無いときは undefined */
  allowedNotationFlag?: '0' | '1';
  objectUse: string;
  brSeverityLevel?: string;
  rulesContext?: string;
}

/** `nonContextRule` 1 件（機械では判定できない。手動確認の項目） */
export interface BrexNonContextRule {
  kind: 'nonContext';
  ruleId?: string;
  id?: string;
  text: string;
  brSeverityLevel?: string;
}

/** `contextRules` 1 ブロック */
export interface BrexContextRules {
  /** `@rulesContext`（対象スキーマの URL）。省略時はすべてのスキーマに共通 */
  rulesContext?: string;
  structureRules: BrexStructureRule[];
  notationRules: BrexNotationRule[];
}

export interface SnsNode {
  snsCode: string;
  snsTitle: string;
  children: SnsNode[];
}

/** `snsRules/snsDescr` 1 件 */
export interface SnsDescription {
  systems: SnsNode[];
}

/** BREX データモジュール全体 */
export interface BrexDocument {
  dmCode: DmCode;
  issueInfo?: IssueInfo;
  /**
   * この BREX のデータモジュール自身が従う S1000D の版（`xsi:noNamespaceSchemaLocation` の `S1000D_<版>`）。
   * 読めなければ付かない。既定 BREX では、その既定 BREX がどの版の決まりを書いたものかを表す
   */
  specIssue?: string;
  /** 題名（techName / infoName） */
  title?: string;
  /** この BREX が従う上位の BREX。既定 BREX は自分自身を指す */
  brexDmRef?: DmRef;
  /** `brex/@defaultBrSeverityLevel` */
  defaultBrSeverityLevel?: string;
  /** `brex/commonInfo` の文字列 */
  commonInfo?: string;
  snsRules: SnsDescription[];
  contextRules: BrexContextRules[];
  nonContextRules: BrexNonContextRule[];
}

/** 違反の種類 */
export type ViolationKind =
  /** allowedObjectFlag=0 の対象が存在した */
  | 'forbidden'
  /** allowedObjectFlag=1 の対象が存在しなかった */
  | 'missing'
  /** 対象の値が objectValue のどれにも合わなかった */
  | 'value'
  /** 対象の DM が使う NOTATION が許可されていない */
  | 'notation';

export interface NodeLocation {
  /** ルートからの簡易なパス（例: /dmodule/content/description/levelledPara[2]/para） */
  path: string;
  line?: number;
  column?: number;
}

export interface BrexViolation {
  kind: ViolationKind;
  ruleId?: string;
  objectPath?: string;
  objectUse: string;
  brSeverityLevel?: string;
  rulesContext?: string;
  location?: NodeLocation;
  actualValue?: string;
  /**
   * value 違反のとき、許可されている値の一覧（valueAllowed）。
   * notation 違反のとき、使ってよい NOTATION の集合（集合が決まっている層だけ。除外だけの層では undefined）
   */
  allowedValues?: string[];
}

/** XPath を評価できなかったルール */
export interface SkippedRule {
  ruleId?: string;
  objectPath: string;
  error: string;
}

/**
 * `brexDmRef` が指した発行番号と、照合に使った BREX の発行番号の関係（shuji-bonji/s1000d-stack#37）。
 * 発行番号は、S1000D の版（Issue）ではなく、BREX のデータモジュール自身の版（`issueInfo`）
 */
export interface BrexIssueSelection {
  /** `brexDmRef` に書かれていた発行情報。書かれていなければ付かない */
  requested?: IssueInfo;
  /** 照合に使った BREX の発行情報（その BREX 自身の `issueInfo`） */
  used?: IssueInfo;
  /** `requested` の版の BREX が見つからず、別の版（発行番号のいちばん大きいもの）を使ったときだけ true */
  requestedNotFound?: true;
  /** `used` より発行番号の大きい版が同じ CSDB にあるとき、その中でいちばん大きいもの */
  newerIssue?: IssueInfo;
  /** `used` が作業中の版（`inWork` が `00` でない）のときだけ true */
  inWork?: true;
}

/** BREX 1 層に対する照合結果 */
export interface BrexLayerReport {
  brex: { dmCode: DmCode; issueInfo?: IssueInfo; title?: string };
  /**
   * この層の BREX を、`brexDmRef` からどの発行番号で選んだか。連鎖をたどって選んだ層に付く
   * （`extraLayers` で渡した層と、`checkAgainstBrexLayer` を直接呼んだ結果には付かない）
   */
  selection?: BrexIssueSelection;
  /** 対象 DM のスキーマに当てはまり、評価したルールの数 */
  evaluatedRules: number;
  violations: BrexViolation[];
  skipped: SkippedRule[];
  /** 手動で確認する項目（nonContextRules） */
  manualChecks: BrexNonContextRule[];
}

/** 連鎖全体に対する照合結果 */
export interface BrexCheckReport {
  target: {
    dmCode?: DmCode;
    /** ルートが pm のとき */
    pmCode?: PmCode;
    /** ルートが comment のとき */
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
    schemaLocation?: string;
    schemaName?: string;
  };
  layers: BrexLayerReport[];
  /** 連鎖の中で見つからなかった BREX */
  unresolved: DmRef[];
  /**
   * 照合した層の中に、S1000D の既定 BREX があるか（`extraLayers` で渡したものを含む）。
   * false のとき、既定 BREX の決まりには照合していない（連鎖が自作の BREX で終わった、途中で見つからなかった、
   * 版が違うので照合しなかった、のどれか）
   */
  defaultBrexReached: boolean;
  /**
   * 連鎖の中の既定 BREX の版が、文書の版と違ったので、その層に照合しなかったときだけ付く
   * （shuji-bonji/s1000d-stack#34）。パッチを外した元の版で比べる
   */
  issueMismatch?: BrexIssueMismatch;
  /**
   * 文書に `brexDmRef` が無かったときだけ付く（連鎖をたどる `checkAgainstBrexChain` の結果だけ。
   * shuji-bonji/s1000d-stack#39）。
   * - `optional`: ICN メタデータファイル（IMF）。XSD は `imfStatus` の `brexDmRef` を省くことを認めている
   * - `not-in-schema`: Issue 4.0 系の、データモジュール以外の文書。XSD に `brexDmRef` を置く場所が無い
   * - `missing`: それ以外。XSD は `brexDmRef` を求めている（XSD 検証が誤りを返す）
   */
  noBrexDmRef?: NoBrexDmRef;
  /**
   * どの層にも違反が無く、評価できなかったルールも照合しなかった層も無いとき true。
   * 照合した層が 1 つも無いときは false（何にも照合していないものを、通ったとは言わない。#39）
   */
  passed: boolean;
}

/** 文書に `brexDmRef` が無い理由の区分（`BrexCheckReport.noBrexDmRef`） */
export type NoBrexDmRef = 'optional' | 'not-in-schema' | 'missing';

/** 文書の版と違う版の既定 BREX に連鎖がつながっていたこと */
export interface BrexIssueMismatch {
  /** 文書の版（`xsi:noNamespaceSchemaLocation` の `S1000D_<版>`） */
  documentIssue: string;
  /** 連鎖の中の既定 BREX の版（その既定 BREX 自身の `S1000D_<版>`） */
  brexIssue: string;
  /** その既定 BREX */
  dmCode: DmCode;
  issueInfo?: IssueInfo;
}
