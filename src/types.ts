/**
 * 共有型。S1000D の識別子（DMC・ICN）と、データモジュールの識別・状態部の読み取り結果。
 *
 * 用語は S1000D の要素名・属性名に合わせる（modelIdentCode など）。
 * 日本語の説明は JSDoc に置き、プロパティ名は英語のまま使う。
 */

/** 解析の結果。失敗したときは `ok: false` と理由を返し、例外は投げない。 */
export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * データモジュールコード（DMC）の構成要素。
 * 例: `S1000DBIKE-AAA-D00-00-00-00AA-041A-A`
 */
export interface DmCode {
  /** モデル識別コード（2〜14 文字） */
  modelIdentCode: string;
  /** システム差異コード（1〜4 文字） */
  systemDiffCode: string;
  /** システムコード（2〜3 文字） */
  systemCode: string;
  /** サブシステムコード（1 文字） */
  subSystemCode: string;
  /** サブサブシステムコード（1 文字） */
  subSubSystemCode: string;
  /** 組立コード（2 または 4 文字） */
  assyCode: string;
  /** 分解コード（2 文字） */
  disassyCode: string;
  /** 分解コードバリアント（1〜3 文字） */
  disassyCodeVariant: string;
  /** 情報コード（3 文字） */
  infoCode: string;
  /** 情報コードバリアント（1 文字） */
  infoCodeVariant: string;
  /** アイテムロケーションコード（1 文字） */
  itemLocationCode: string;
  /** 学習コード（3 文字、学習用データモジュールのみ） */
  learnCode?: string;
  /** 学習イベントコード（1 文字、学習用データモジュールのみ） */
  learnEventCode?: string;
}

/** 発行情報。`issueInfo` 要素に対応する。 */
export interface IssueInfo {
  issueNumber: string;
  inWork: string;
}

/** 言語。`language` 要素に対応する。 */
export interface Language {
  languageIsoCode: string;
  countryIsoCode: string;
}

/**
 * ファイル名に含まれる DMC の付加情報。
 * 例: `DMC-S1000DBIKE-AAA-D00-00-00-00AA-041A-A_013-00_EN-US.XML`
 */
export interface DmcFileName {
  dmCode: DmCode;
  issueInfo?: IssueInfo;
  language?: Language;
  extension?: string;
}

/**
 * ICN（Information Control Number）。2 つの書式がある。
 * - MIC 基準: `ICN-<MIC>-<SDC>-<SNS>-<責任企業>-<CAGE>-<固有番号>-<バリアント>-<版>-<機密区分>`
 * - CAGE 基準: `ICN-<CAGE>-<固有番号>-<版>-<機密区分>`
 */
export type Icn =
  | {
      form: 'mic';
      modelIdentCode: string;
      systemDiffCode: string;
      /** システム・サブシステム・サブサブシステム・組立を連結した部分 */
      sns: string;
      responsiblePartnerCompanyCode: string;
      originatorCode: string;
      uniqueIdentifier: string;
      variantCode: string;
      issueNumber: string;
      securityClassification: string;
    }
  | {
      form: 'cage';
      originatorCode: string;
      uniqueIdentifier: string;
      issueNumber: string;
      securityClassification: string;
    };

/**
 * パブリケーションモジュールコード（PMC）。`pmCode` 要素の属性に対応する。
 * 例: `S1000DBIKE-B6865-EPWG1-00`
 */
export interface PmCode {
  modelIdentCode: string;
  /** 発行者コード（5 文字） */
  pmIssuer: string;
  /** 出版物番号（5 文字） */
  pmNumber: string;
  /** 巻（2 文字） */
  pmVolume: string;
}

/** ファイル名に含まれる PMC の付加情報。例: `PMC-S1000DBIKE-B6865-EPWG1-00_006-00_EN-US.XML` */
export interface PmcFileName {
  pmCode: PmCode;
  issueInfo?: IssueInfo;
  language?: Language;
  extension?: string;
}

/**
 * データ更新ファイル（UPF）のコード。`updateCode` 要素の属性に対応する（`update.xsd`）。
 * `objectIdentCode` と、`dmCode` と同じ 11 個の属性を持つ。
 * 例: `UPF-S1000DLIGHTING-AAA-D00-00-00-00AA-00GA-D`
 */
export interface UpdateCode extends Omit<DmCode, 'learnCode' | 'learnEventCode'> {
  /** 対象の種類。XSD の列挙（`UPF`・`DMC` など）を、書かれた値のまま返す */
  objectIdentCode: string;
}

/**
 * SCORM コンテンツパッケージのコード。`scormContentPackageCode` 要素の属性に対応する（`scormcontentpackage.xsd`）。
 * 例: `S1000DBIKE-06RT9-00001-00`（ファイル名では先頭に `SMC-` が付く）
 */
export interface ScormContentPackageCode {
  modelIdentCode: string;
  /** 発行者コード */
  scormContentPackageIssuer: string;
  /** 番号 */
  scormContentPackageNumber: string;
  /** 巻 */
  scormContentPackageVolume: string;
}

/** データモジュールへの参照（`dmRef` 要素の中の `dmRefIdent`）。 */
export interface DmRef {
  dmCode: DmCode;
  issueInfo?: IssueInfo;
  language?: Language;
}

/**
 * 更新の理由（`dmStatus/reasonForUpdate`）の 1 件。値は解釈しない（`updateReasonType` の `urt01` などの意味を付けない）。
 * 内容部の要素は、変更の印の `reasonForUpdateRefIds` でこの `id` を指す
 */
export interface ReasonForUpdate {
  /** `@id` */
  id?: string;
  /** `@updateReasonType`（書かれた値のまま） */
  updateReasonType?: string;
  /** `@updateHighlight`（書かれた値のまま。"0" か "1"） */
  updateHighlight?: string;
  /** `@applicRefId` */
  applicRefId?: string;
  /** 上の 4 つのほかに書かれている属性（`controlAuthorityRefs` など） */
  attrs?: Record<string, string>;
  /** 子の `simplePara`・`simpleRefPara` の文を、並びの順に。DM への参照は `[→ DMC]` の形で埋め込む */
  paragraphs: string[];
}

/**
 * 識別・状態部（`identAndStatusSection`）から読み取れる主な情報。
 * 要素が無いものは undefined。
 */
/**
 * 内容を管理する機関 1 つ（Issue 7 の `dmStatus/controlAuthorityGroup/controlAuthority`）。値は解釈しない
 * （`controlAuthorityType` の `cat01` などの意味は、プロジェクトが決める）。
 * 内容部の要素は、属性 `controlAuthorityRefs` でこの `id` を指す
 */
export interface ControlAuthority {
  /** `@id` */
  id?: string;
  /** `@controlAuthorityType`（書かれた値のまま） */
  type?: string;
  /** `@controlAuthoritySource`（内容を管理する機関） */
  source?: string;
  /** `@controlAuthorityValue`（根拠の規則などの引用） */
  value?: string;
  /** `controlAuthorityText/para` の文 */
  text?: string;
  /** `dmRef`（文の代わりに、別のデータモジュールを指しているとき） */
  dmRef?: DmRef;
  /** `symbol/@infoEntityIdent`（機関の記号の ICN）を、並びの順に */
  symbols?: string[];
  /** `@applicRefId` */
  applicRefId?: string;
  /** 上のほかに書かれている属性（変更の印、機密区分など） */
  attrs?: Record<string, string>;
}

export interface IdentAndStatus {
  dmCode: DmCode;
  language?: Language;
  issueInfo?: IssueInfo;
  /** `issueDate` を YYYY-MM-DD に組み立てたもの */
  issueDate?: string;
  techName?: string;
  infoName?: string;
  infoNameVariant?: string;
  securityClassification?: string;
  responsiblePartnerCompany?: { enterpriseCode?: string; enterpriseName?: string };
  originator?: { enterpriseCode?: string; enterpriseName?: string };
  /** 適用性の表示文（`applic/displayText` の文字列。無ければ undefined） */
  applicDisplayText?: string;
  /** このデータモジュールが従う BREX の参照 */
  brexDmRef?: DmRef;
  /** `dmStatus/@issueType` */
  issueType?: string;
  /** 内容を管理する機関（`dmStatus/controlAuthorityGroup/controlAuthority`。Issue 7）を、並びの順に。1 つも無ければ undefined */
  controlAuthorities?: ControlAuthority[];
  /** 更新の理由（`dmStatus/reasonForUpdate`）を、並びの順に。1 つも無ければ undefined */
  reasonForUpdates?: ReasonForUpdate[];
  /** `qualityAssurance` の子要素名（unverified / firstVerification / secondVerification） */
  qualityAssurance?: string;
}

/**
 * データモジュール全体の要約。XML を読んだ直後に得られる、識別・状態部より外側の情報を含む。
 */
export interface DataModuleInfo {
  /** ルート要素名（dmodule / pm / dml / ddn / comment / icnMetadataFile など） */
  rootElement: string;
  /** `xsi:noNamespaceSchemaLocation` の値 */
  schemaLocation?: string;
  /** スキーマのファイル名から得たデータモジュールの種類（brex / descript / proced など） */
  schemaName?: string;
  /** スキーマの URL から推定した S1000D の版（例: "7", "5.0", "4.2"）。推定できなければ undefined */
  issue?: string;
  /** DOCTYPE の内部サブセットに ENTITY 宣言があるか */
  hasEntityDeclarations: boolean;
  identAndStatus?: IdentAndStatus;
}
