/**
 * データモジュールの XML を読み、識別・状態部（identAndStatusSection）を取り出す。
 *
 * 根拠: S1000D Chap 3.9.5.1（Identification and status section）。
 * 対象はデータモジュール（ルート `dmodule`）。パブリケーションモジュールなど他の CSDB オブジェクトは
 * `readDataModuleInfo` で種類だけ分かり、`identAndStatus` は undefined になる。
 */
import type { CommentCode, CommentType } from './comment/types.js';
import type { DdnCode, DmlCode } from './dml/types.js';
import { formatDmc } from './dmc.js';
import { parseSchemaLocation } from './schema-location.js';
import type {
  ControlAuthority,
  DataModuleInfo,
  DmCode,
  DmRef,
  IdentAndStatus,
  IssueInfo,
  Language,
  ParseResult,
  PmCode,
  ReasonForUpdate,
  ScormContentPackageCode,
  UpdateCode,
} from './types.js';
import { defaultXmlEngine } from './xml/xmldom-fontoxpath.js';
import type { Document, Element, Node, XmlEngine } from './xml/engine.js';

function attr(el: Element | undefined, name: string): string | undefined {
  const v = el?.getAttribute(name);
  return v === null || v === undefined || v === '' ? undefined : v;
}

function firstElement(engine: XmlEngine, expr: string, ctx: Node): Element | undefined {
  const n = engine.selectNodes(expr, ctx)[0];
  return n && n.nodeType === 1 ? (n as Element) : undefined;
}

function childElements(el: Element): Element[] {
  return Array.from(el.childNodes).filter((n): n is Element => n.nodeType === 1);
}

/** 更新の理由の段落（`simplePara`・`simpleRefPara`）の文。DM への参照は `[→ DMC]` の形で埋め込む */
function reasonParagraphText(el: Element): string {
  const parts: string[] = [];
  for (const n of Array.from(el.childNodes)) {
    if (n.nodeType === 3 || n.nodeType === 4) {
      parts.push(n.nodeValue ?? '');
      continue;
    }
    if (n.nodeType !== 1) continue;
    const c = n as Element;
    if (c.nodeName === 'dmRef') {
      const code = childElements(c)
        .filter((e) => e.nodeName === 'dmRefIdent')
        .flatMap((e) => childElements(e))
        .find((e) => e.nodeName === 'dmCode');
      const dm = code ? readDmCodeElement(code) : undefined;
      if (dm?.ok) {
        parts.push(` [→ ${formatDmc(dm.value)}] `);
        continue;
      }
    }
    parts.push(reasonParagraphText(c));
  }
  return parts.join('').replace(/\s+/g, ' ').trim();
}

/** `dmStatus` の直下の `reasonForUpdate` を、並びの順に読む。値は解釈しない */
function readReasonForUpdates(status: Element): ReasonForUpdate[] {
  const out: ReasonForUpdate[] = [];
  for (const el of childElements(status)) {
    if (el.nodeName !== 'reasonForUpdate') continue;
    const item: ReasonForUpdate = {
      paragraphs: childElements(el).map((p) => reasonParagraphText(p)),
    };
    const rest: Record<string, string> = {};
    for (const a of Array.from(el.attributes)) {
      if (a.value === '') continue;
      if (a.name === 'id') item.id = a.value;
      else if (a.name === 'updateReasonType') item.updateReasonType = a.value;
      else if (a.name === 'updateHighlight') item.updateHighlight = a.value;
      else if (a.name === 'applicRefId') item.applicRefId = a.value;
      else rest[a.name] = a.value;
    }
    if (Object.keys(rest).length > 0) item.attrs = rest;
    out.push(item);
  }
  return out;
}

/** `dmStatus/controlAuthorityGroup` の `controlAuthority` を、並びの順に読む。値は解釈しない */
function readControlAuthorities(status: Element, engine: XmlEngine): ControlAuthority[] {
  const out: ControlAuthority[] = [];
  for (const group of childElements(status)) {
    if (group.nodeName !== 'controlAuthorityGroup') continue;
    for (const el of childElements(group)) {
      if (el.nodeName !== 'controlAuthority') continue;
      const item: ControlAuthority = {};
      const rest: Record<string, string> = {};
      for (const a of Array.from(el.attributes)) {
        if (a.value === '') continue;
        if (a.name === 'id') item.id = a.value;
        else if (a.name === 'controlAuthorityType') item.type = a.value;
        else if (a.name === 'controlAuthoritySource') item.source = a.value;
        else if (a.name === 'controlAuthorityValue') item.value = a.value;
        else if (a.name === 'applicRefId') item.applicRefId = a.value;
        else rest[a.name] = a.value;
      }
      for (const c of childElements(el)) {
        if (c.nodeName === 'controlAuthorityText') {
          const text = childElements(c)
            .map((p) => reasonParagraphText(p))
            .join('\n');
          if (text !== '') item.text = text;
        } else if (c.nodeName === 'dmRef') {
          const ref = readDmRef(c, engine);
          if (ref.ok) item.dmRef = ref.value;
        } else if (c.nodeName === 'symbol') {
          const icn = attr(c, 'infoEntityIdent');
          if (icn) (item.symbols ??= []).push(icn);
        }
      }
      if (Object.keys(rest).length > 0) item.attrs = rest;
      out.push(item);
    }
  }
  return out;
}

/** `dmCode` 要素の属性から DmCode を組み立てる。 */
export function readDmCodeElement(el: Element): ParseResult<DmCode> {
  const required = [
    'modelIdentCode',
    'systemDiffCode',
    'systemCode',
    'subSystemCode',
    'subSubSystemCode',
    'assyCode',
    'disassyCode',
    'disassyCodeVariant',
    'infoCode',
    'infoCodeVariant',
    'itemLocationCode',
  ] as const;
  const value: Partial<DmCode> = {};
  for (const name of required) {
    const v = attr(el, name);
    if (v === undefined) return { ok: false, error: `dmCode is missing attribute ${name}` };
    value[name] = v;
  }
  const learnCode = attr(el, 'learnCode');
  const learnEventCode = attr(el, 'learnEventCode');
  if (learnCode !== undefined) value.learnCode = learnCode;
  if (learnEventCode !== undefined) value.learnEventCode = learnEventCode;
  return { ok: true, value: value as DmCode };
}

export function readIssueInfo(el: Element | undefined): IssueInfo | undefined {
  const issueNumber = attr(el, 'issueNumber');
  const inWork = attr(el, 'inWork');
  return issueNumber !== undefined ? { issueNumber, inWork: inWork ?? '00' } : undefined;
}

function readLanguage(el: Element | undefined): Language | undefined {
  const languageIsoCode = attr(el, 'languageIsoCode');
  const countryIsoCode = attr(el, 'countryIsoCode');
  return languageIsoCode !== undefined && countryIsoCode !== undefined
    ? { languageIsoCode, countryIsoCode }
    : undefined;
}

function readEnterprise(el: Element | undefined, engine: XmlEngine) {
  if (!el) return undefined;
  return {
    enterpriseCode: attr(el, 'enterpriseCode'),
    enterpriseName: engine.selectString('enterpriseName', el)?.trim(),
  };
}

/** `dmRef` 要素（`dmRefIdent` を含む）から DmRef を読む。 */
export function readDmRef(
  dmRefEl: Element,
  engine: XmlEngine = defaultXmlEngine,
): ParseResult<DmRef> {
  const codeEl = firstElement(engine, 'dmRefIdent/dmCode', dmRefEl);
  if (!codeEl) return { ok: false, error: 'dmRef has no dmRefIdent/dmCode' };
  const dmCode = readDmCodeElement(codeEl);
  if (!dmCode.ok) return dmCode;
  const value: DmRef = { dmCode: dmCode.value };
  const issueInfo = readIssueInfo(firstElement(engine, 'dmRefIdent/issueInfo', dmRefEl));
  const language = readLanguage(firstElement(engine, 'dmRefIdent/language', dmRefEl));
  if (issueInfo) value.issueInfo = issueInfo;
  if (language) value.language = language;
  return { ok: true, value };
}

/** 識別・状態部を読む。`dmodule` 以外のルートでは失敗を返す。 */
export function readIdentAndStatus(
  document: Document,
  engine: XmlEngine = defaultXmlEngine,
): ParseResult<IdentAndStatus> {
  const root = document.documentElement;
  if (!root || root.nodeName !== 'dmodule') {
    return {
      ok: false,
      error: `Root element is "${root?.nodeName ?? '(none)'}", expected "dmodule"`,
    };
  }
  const section = firstElement(engine, 'identAndStatusSection', root);
  if (!section) return { ok: false, error: 'dmodule has no identAndStatusSection' };

  const codeEl = firstElement(engine, 'dmAddress/dmIdent/dmCode', section);
  if (!codeEl) return { ok: false, error: 'identAndStatusSection has no dmAddress/dmIdent/dmCode' };
  const dmCode = readDmCodeElement(codeEl);
  if (!dmCode.ok) return dmCode;

  const value: IdentAndStatus = { dmCode: dmCode.value };
  const language = readLanguage(firstElement(engine, 'dmAddress/dmIdent/language', section));
  const issueInfo = readIssueInfo(firstElement(engine, 'dmAddress/dmIdent/issueInfo', section));
  if (language) value.language = language;
  if (issueInfo) value.issueInfo = issueInfo;

  const dateEl = firstElement(engine, 'dmAddress/dmAddressItems/issueDate', section);
  const y = attr(dateEl, 'year');
  const mo = attr(dateEl, 'month');
  const d = attr(dateEl, 'day');
  if (y && mo && d) value.issueDate = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;

  const title = 'dmAddress/dmAddressItems/dmTitle/';
  value.techName = engine.selectString(title + 'techName', section)?.trim();
  value.infoName = engine.selectString(title + 'infoName', section)?.trim();
  value.infoNameVariant = engine.selectString(title + 'infoNameVariant', section)?.trim();

  const status = firstElement(engine, 'dmStatus', section);
  if (status) {
    value.issueType = attr(status, 'issueType');
    value.securityClassification = attr(
      firstElement(engine, 'security', status),
      'securityClassification',
    );
    value.responsiblePartnerCompany = readEnterprise(
      firstElement(engine, 'responsiblePartnerCompany', status),
      engine,
    );
    value.originator = readEnterprise(firstElement(engine, 'originator', status), engine);
    value.applicDisplayText = engine
      .selectString('applic/displayText', status)
      ?.replace(/\s+/g, ' ')
      .trim();
    const brexRef = firstElement(engine, 'brexDmRef/dmRef', status);
    if (brexRef) {
      const ref = readDmRef(brexRef, engine);
      if (ref.ok) value.brexDmRef = ref.value;
    }
    const qa = firstElement(engine, 'qualityAssurance/*', status);
    if (qa) value.qualityAssurance = qa.nodeName;
    const authorities = readControlAuthorities(status, engine);
    if (authorities.length > 0) value.controlAuthorities = authorities;
    const reasons = readReasonForUpdates(status);
    if (reasons.length > 0) value.reasonForUpdates = reasons;
  }
  return { ok: true, value };
}

/**
 * ルート要素ごとの状態部（`brexDmRef` を持つ要素）への経路。探す順に並べる。
 * XSD で `brexDmRef` を置ける状態部は、この 8 つ（Issue 4.1・4.2・7 の `xml_schema_flat/` で確かめた。
 * shuji-bonji/s1000d-stack#39）。Issue 4.0 系は `dmStatus` だけに置ける。
 */
const STATUS_PATHS = [
  'identAndStatusSection/dmStatus', // dmodule
  'identAndStatusSection/pmStatus', // pm
  'identAndStatusSection/commentStatus', // comment
  'identAndStatusSection/dmlStatus', // dml
  'identAndStatusSection/ddnStatus', // ddn
  'updateIdentAndStatusSection/updateStatus', // dataUpdateFile（UPF）
  'imfIdentAndStatusSection/imfStatus', // icnMetadataFile（IMF）
  'identAndStatusSection/scormContentPackageStatus', // scormContentPackage
] as const;

/**
 * ルートが `dmodule` / `pm` / `comment` / `dml` / `ddn` / `dataUpdateFile` / `icnMetadataFile` /
 * `scormContentPackage` のどれでも、状態部の `brexDmRef/dmRef` を読む。BREX の連鎖をたどる最初の参照になる。
 * 参照が無い、または読めないときは undefined。
 */
export function readBrexDmRefOf(
  document: Document,
  engine: XmlEngine = defaultXmlEngine,
): DmRef | undefined {
  const root = document.documentElement;
  if (!root) return undefined;
  for (const path of STATUS_PATHS) {
    const ref = firstElement(engine, `${path}/brexDmRef/dmRef`, root);
    if (!ref) continue;
    const r = readDmRef(ref, engine);
    return r.ok ? r.value : undefined;
  }
  return undefined;
}

/** `pmCode` 要素の属性から PmCode を組み立てる。属性が欠けていれば undefined。 */
export function readPmCodeElement(el: Element): PmCode | undefined {
  const modelIdentCode = attr(el, 'modelIdentCode');
  const pmIssuer = attr(el, 'pmIssuer');
  const pmNumber = attr(el, 'pmNumber');
  const pmVolume = attr(el, 'pmVolume');
  return modelIdentCode && pmIssuer && pmNumber && pmVolume
    ? { modelIdentCode, pmIssuer, pmNumber, pmVolume }
    : undefined;
}

/** `commentCode` 要素の属性から CommentCode を組み立てる。属性が欠けていれば undefined。 */
export function readCommentCodeElement(el: Element): CommentCode | undefined {
  const modelIdentCode = attr(el, 'modelIdentCode');
  const senderIdent = attr(el, 'senderIdent');
  const yearOfDataIssue = attr(el, 'yearOfDataIssue');
  const seqNumber = attr(el, 'seqNumber');
  const commentType = attr(el, 'commentType');
  return modelIdentCode && senderIdent && yearOfDataIssue && seqNumber && commentType
    ? {
        modelIdentCode,
        senderIdent,
        yearOfDataIssue,
        seqNumber,
        commentType: commentType as CommentType,
      }
    : undefined;
}

/** 要素の属性を、名前の並びのとおりに読む。1 つでも欠けていれば undefined。 */
function readAttrs<K extends string>(
  el: Element | undefined,
  names: readonly K[],
): Record<K, string> | undefined {
  if (!el) return undefined;
  const out = {} as Record<K, string>;
  for (const n of names) {
    const v = attr(el, n);
    if (v === undefined) return undefined;
    out[n] = v;
  }
  return out;
}

/**
 * データモジュール以外の文書の識別。ルート要素ごとに、コードは 1 つだけ入る。
 * コードの要素が無い、または属性が欠けているときは、そのコードを付けない（XSD の検証で分かる誤り）。
 */
export interface NonDmIdent {
  /** ルートが `pm` のとき */
  pmCode?: PmCode;
  /** ルートが `comment` のとき */
  commentCode?: CommentCode;
  /** ルートが `dml` のとき */
  dmlCode?: DmlCode;
  /** ルートが `ddn` のとき */
  ddnCode?: DdnCode;
  /** ルートが `dataUpdateFile`（UPF）のとき */
  updateCode?: UpdateCode;
  /** ルートが `icnMetadataFile`（IMF）のとき。`imfCode/@imfIdentIcn` の文字列のまま（XSD の型は xs:string） */
  imfCode?: string;
  /** ルートが `scormContentPackage` のとき */
  scormContentPackageCode?: ScormContentPackageCode;
  /** 識別の `issueInfo`。`comment` と `ddn` の識別には `issueInfo` が無い */
  issueInfo?: IssueInfo;
}

/** ルート要素 → 識別の要素（`pmIdent` など）への経路。Issue 4.0〜7 の `xml_schema_flat/` で同じ（shuji-bonji/s1000d-stack#41） */
const NON_DM_IDENT_PATHS: Record<string, string> = {
  pm: 'identAndStatusSection/pmAddress/pmIdent',
  comment: 'identAndStatusSection/commentAddress/commentIdent',
  dml: 'identAndStatusSection/dmlAddress/dmlIdent',
  ddn: 'identAndStatusSection/ddnAddress/ddnIdent',
  dataUpdateFile: 'updateIdentAndStatusSection/updateAddress/updateIdent',
  icnMetadataFile: 'imfIdentAndStatusSection/imfAddress/imfIdent',
  scormContentPackage: 'identAndStatusSection/scormContentPackageAddress/scormContentPackageIdent',
};

/**
 * ルートが `pm` / `comment` / `dml` / `ddn` / `dataUpdateFile`（UPF）/ `icnMetadataFile`（IMF）/
 * `scormContentPackage` の文書の、識別のコードと発行番号を読む（`dmodule` では空）。
 * `readIdentAndStatus` は `dmodule` 専用なので、それ以外の文書の対象情報（報告用）はこちらで補う。
 */
export function readNonDmIdent(
  document: Document,
  engine: XmlEngine = defaultXmlEngine,
): NonDmIdent {
  const root = document.documentElement;
  const path = root ? NON_DM_IDENT_PATHS[root.nodeName] : undefined;
  if (!root || !path) return {};
  const ident = firstElement(engine, path, root);
  if (!ident) return {};
  const code = (name: string) => firstElement(engine, name, ident);
  const out: NonDmIdent = {};
  switch (root.nodeName) {
    case 'pm': {
      const el = code('pmCode');
      const pmCode = el && readPmCodeElement(el);
      if (pmCode) out.pmCode = pmCode;
      break;
    }
    case 'comment': {
      const el = code('commentCode');
      const commentCode = el && readCommentCodeElement(el);
      if (commentCode) out.commentCode = commentCode;
      break;
    }
    case 'dml': {
      const dmlCode = readAttrs(code('dmlCode'), [
        'modelIdentCode',
        'senderIdent',
        'dmlType',
        'yearOfDataIssue',
        'seqNumber',
      ]);
      if (dmlCode) out.dmlCode = dmlCode;
      break;
    }
    case 'ddn': {
      const ddnCode = readAttrs(code('ddnCode'), [
        'modelIdentCode',
        'senderIdent',
        'receiverIdent',
        'yearOfDataIssue',
        'seqNumber',
      ]);
      if (ddnCode) out.ddnCode = ddnCode;
      break;
    }
    case 'dataUpdateFile': {
      // objectIdentCode と、dmCode と同じ 11 個の属性（update.xsd。学習コードの属性は無い）
      const updateCode = readAttrs(code('updateCode'), [
        'objectIdentCode',
        'modelIdentCode',
        'systemDiffCode',
        'systemCode',
        'subSystemCode',
        'subSubSystemCode',
        'assyCode',
        'disassyCode',
        'disassyCodeVariant',
        'infoCode',
        'infoCodeVariant',
        'itemLocationCode',
      ]);
      if (updateCode) out.updateCode = updateCode;
      break;
    }
    case 'icnMetadataFile': {
      const imfCode = attr(code('imfCode'), 'imfIdentIcn');
      if (imfCode !== undefined) out.imfCode = imfCode;
      break;
    }
    case 'scormContentPackage': {
      const scormContentPackageCode = readAttrs(code('scormContentPackageCode'), [
        'modelIdentCode',
        'scormContentPackageIssuer',
        'scormContentPackageNumber',
        'scormContentPackageVolume',
      ]);
      if (scormContentPackageCode) out.scormContentPackageCode = scormContentPackageCode;
      break;
    }
  }
  const issueInfo = readIssueInfo(code('issueInfo'));
  if (issueInfo) out.issueInfo = issueInfo;
  return out;
}

/**
 * 報告の `target` に載せる識別。`dmodule` なら `dmCode`、それ以外ならその文書のコードと、あれば発行番号。
 * `checkAgainstBrexChain`・`checkAgainstBrexLayers`・`verifyDataModule` が同じものを返すために使う（#41）。
 */
export function readTargetIdent(
  info: DataModuleInfo,
  document: Document,
  engine: XmlEngine = defaultXmlEngine,
): { dmCode?: DmCode } & NonDmIdent {
  const { issueInfo: nonDmIssueInfo, ...codes } = readNonDmIdent(document, engine);
  const issueInfo = info.identAndStatus?.issueInfo ?? nonDmIssueInfo;
  return {
    dmCode: info.identAndStatus?.dmCode,
    ...codes,
    ...(issueInfo ? { issueInfo } : {}),
  };
}

/** `updateCode` を文字列にする。例: `UPF-S1000DLIGHTING-AAA-D00-00-00-00AA-00GA-D` */
export function formatUpdateCode(code: UpdateCode): string {
  const { objectIdentCode, ...dm } = code;
  return `${objectIdentCode}-${formatDmc(dm)}`;
}

/** `scormContentPackageCode` を文字列にする。例: `S1000DBIKE-06RT9-00001-00` */
export function formatScormContentPackageCode(code: ScormContentPackageCode): string {
  return `${code.modelIdentCode}-${code.scormContentPackageIssuer}-${code.scormContentPackageNumber}-${code.scormContentPackageVolume}`;
}

/**
 * XML 文字列からデータモジュールの要約を読む。
 * 種類（スキーマ名）と版は `xsi:noNamespaceSchemaLocation` から推定し、
 * ルートが `dmodule` なら識別・状態部も読む。
 */
export function readDataModuleInfo(
  xml: string,
  engine: XmlEngine = defaultXmlEngine,
): DataModuleInfo {
  const parsed = engine.parse(xml);
  const root = parsed.document.documentElement!;
  const schemaLocation =
    attr(root, 'xsi:noNamespaceSchemaLocation') ?? attr(root, 'noNamespaceSchemaLocation');
  const loc = parseSchemaLocation(schemaLocation);
  const info: DataModuleInfo = {
    rootElement: root.nodeName,
    schemaLocation,
    schemaName: loc.schemaName,
    issue: loc.issue,
    hasEntityDeclarations: parsed.hasEntityDeclarations,
  };
  if (root.nodeName === 'dmodule') {
    const ident = readIdentAndStatus(parsed.document, engine);
    if (ident.ok) info.identAndStatus = ident.value;
  }
  return info;
}
