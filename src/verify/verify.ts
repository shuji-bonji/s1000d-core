/**
 * データモジュール 1 件の検証をまとめて行い、`VerificationStatus` と各工程の詳細を返す。
 *
 * 工程: 1. 整形式と識別・状態部 → 2. XSD（SchemaValidator）→ 3. BREX（checkAgainstBrexChain）→ 4. 参照（段階 2 の作業 3 で実装）。
 * XSD に違反があっても BREX の照合は続ける（XSD の誤りが BREX の違反を生むことがあるので、呼び出し側が注記する）。
 */
import { formatDmc } from '../dmc.js';
import { readDataModuleInfo, readNonDmIdent } from '../data-module.js';
import type { DataModuleInfo } from '../types.js';
import { XmlParseError, type XmlEngine } from '../xml/engine.js';
import { defaultXmlEngine } from '../xml/xmldom-fontoxpath.js';
import {
  SchemaLoadError,
  type SchemaValidationError,
  type SchemaValidator,
} from '../xml/schema-validator.js';
import { checkAgainstBrexChain, type BrexResolver } from '../brex/chain.js';
import type { BrexCheckReport, BrexDocument, NoBrexDmRef } from '../brex/types.js';

/**
 * 照合した層が 0 のときの `brex.reason`（shuji-bonji/s1000d-stack#39）。
 * `brexDmRef` の省略を XSD が認めている文書（IMF）と、置く場所が無い文書（Issue 4.0 系の DM 以外）では、
 * 無いことが誤りではないと分かる文にする。それ以外は、これまでと同じ文
 */
export function noBrexDmRefReason(kind: NoBrexDmRef | undefined): string {
  const base = 'no brexDmRef in the document and no BREX layer was given';
  if (kind === 'optional')
    return `${base}. The document is an ICN metadata file (IMF), and the XML schema lets an IMF omit brexDmRef, so its absence is not an error. The IMF was not checked against any BREX: which BREX an IMF without a brexDmRef follows is the project's decision. To check it against a BREX on purpose, name that BREX.`;
  if (kind === 'not-in-schema')
    return `${base}. In S1000D Issue 4.0, only data modules have a brexDmRef; the XML schema of this document type has no place for one, so its absence is not an error. The document was not checked against any BREX. To check it against a BREX on purpose, name that BREX.`;
  return base;
}
import { CsdbIndex } from '../csdb-index.js';
import type { CsdbSource } from '../csdb-source.js';
import { collectReferences } from '../refs/collect.js';
import {
  isSpecificationReference,
  resolveReferences,
  type KnownObject,
  type ReferenceReport,
} from '../refs/resolve.js';
import { findSchemaDirs, locateXsd, type LocateXsdResult, type SchemaDir } from './schemas.js';
import type { BrexLayerIssue, VerificationStatus } from './types.js';

export interface VerifySchemaOptions {
  validator: SchemaValidator;
  /** `xml_schema_flat/` の一覧（findSchemaDirs の結果）か、探す元のフォルダー群 */
  schemaDirs: SchemaDir[] | string[];
  /** 版を明示するとき（schemaLocation からの推定より優先） */
  issue?: string;
}

export interface VerifyBrexOptions {
  resolver: BrexResolver;
  extraLayers?: BrexDocument[];
}

export interface VerifyReferencesOptions {
  /** CSDB の索引、`CsdbSource`、または索引を作る元のフォルダー群。省略すると internalRef / applicRef だけを判定し、他は no-csdb になる */
  csdb?: CsdbIndex | CsdbSource | string[];
}

export interface VerifyOptions {
  /** 報告用のパス */
  path?: string;
  /** 省略か false で XSD 検証を省く（state: not-run） */
  schema?: VerifySchemaOptions | false;
  /** 省略か false で BREX の照合を省く（state: not-run） */
  brex?: VerifyBrexOptions | false;
  /** 省略か false で参照の解決を省く（state: not-run） */
  references?: VerifyReferencesOptions | false;
  engine?: XmlEngine;
  /** テスト用。省略時は現在時刻 */
  now?: () => Date;
}

export interface SchemaDetail {
  xsdPath?: string;
  validator?: string;
  errors: SchemaValidationError[];
  /** XSD を決められなかったときの詳細 */
  locate?: LocateXsdResult;
}

export interface VerifyResult {
  status: VerificationStatus;
  info?: DataModuleInfo;
  schema: SchemaDetail;
  brex?: BrexCheckReport;
  references?: ReferenceReport;
}

function isSchemaDirArray(v: SchemaDir[] | string[]): v is SchemaDir[] {
  return v.length === 0 || typeof v[0] !== 'string';
}

/** 実行環境のオフセット付き ISO 8601（秒まで） */
export function formatLocalIso(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}

export async function verifyDataModule(
  xml: string,
  options: VerifyOptions = {},
): Promise<VerifyResult> {
  const engine = options.engine ?? defaultXmlEngine;
  const now = options.now ?? (() => new Date());

  const status: VerificationStatus = {
    target: { path: options.path },
    wellFormed: true,
    schema: { state: 'not-run' },
    brex: {
      state: 'not-run',
      layers: 0,
      violationCount: 0,
      unresolved: [],
      manualChecks: 0,
      skippedRules: 0,
    },
    references: { state: 'not-run', checked: 0, unresolvedCount: 0 },
    checkedAt: formatLocalIso(now()),
  };
  const schema: SchemaDetail = { errors: [] };

  // 1. 整形式と識別・状態部
  let info: DataModuleInfo | undefined;
  try {
    info = readDataModuleInfo(xml, engine);
  } catch (e) {
    status.wellFormed = false;
    const msg =
      e instanceof XmlParseError
        ? e.issues.map((i) => i.message).join('; ') || e.message
        : String(e);
    status.schema = { state: 'not-run', reason: `not well-formed: ${msg}` };
    status.brex.reason = 'not well-formed';
    status.references.reason = 'not well-formed';
    return { status, schema };
  }
  // pm / comment は identAndStatus が無いので、識別コードを別に読む（dmodule では空）
  const nonDm = readNonDmIdent(engine.parse(xml).document, engine);
  status.target = {
    path: options.path,
    dmCode: info.identAndStatus?.dmCode,
    ...(nonDm.pmCode ? { pmCode: nonDm.pmCode } : {}),
    ...(nonDm.commentCode ? { commentCode: nonDm.commentCode } : {}),
    issueInfo: info.identAndStatus?.issueInfo ?? nonDm.issueInfo,
    schemaName: info.schemaName,
    issue: info.issue,
  };

  // 2. XSD
  if (options.schema) {
    const dirs = isSchemaDirArray(options.schema.schemaDirs)
      ? options.schema.schemaDirs
      : findSchemaDirs(options.schema.schemaDirs);
    const located = locateXsd(info.schemaLocation, dirs, { issue: options.schema.issue });
    schema.locate = located;
    if (!located.ok) {
      status.schema = {
        state: 'schema-not-found',
        reason: `${located.reason}: ${located.message}`,
        ...(located.missingIssue ? { missingIssue: located.missingIssue } : {}),
      };
    } else {
      try {
        const loaded = await options.schema.validator.load(located.xsdPath);
        const r = loaded.validate(xml, { url: options.path });
        schema.xsdPath = located.xsdPath;
        schema.validator = r.validator;
        schema.errors = r.errors;
        if (!r.wellFormed) status.wellFormed = false;
        status.schema = {
          state: r.valid ? 'valid' : 'invalid',
          issue: located.issue,
          xsdPath: located.xsdPath,
          errorCount: r.errors.length,
          validator: r.validator,
          ...(located.issueNotCompared ? { issueNotCompared: located.issueNotCompared } : {}),
        };
      } catch (e) {
        const msg = e instanceof SchemaLoadError ? e.message : String(e);
        schema.xsdPath = located.xsdPath;
        status.schema = {
          state: 'schema-not-found',
          xsdPath: located.xsdPath,
          reason: `failed to load XSD: ${msg}`,
        };
      }
    }
  } else {
    status.schema = { state: 'not-run', reason: 'skipped' };
  }

  // 3. BREX
  let brexReport: BrexCheckReport | undefined;
  if (options.brex) {
    brexReport = await checkAgainstBrexChain(xml, options.brex.resolver, {
      extraLayers: options.brex.extraLayers,
      engine,
    });
    const violationCount = brexReport.layers.reduce((n, l) => n + l.violations.length, 0);
    const skippedRules = brexReport.layers.reduce((n, l) => n + l.skipped.length, 0);
    const manualChecks = brexReport.layers.reduce((n, l) => n + l.manualChecks.length, 0);
    // 照合した層が 0 で、見つからなかった BREX も無いとき（brexDmRef が無く、extraLayers も無い）は、
    // 何にも照合していないので passed とは言わず、not-run にする（brexDmRef があって見つからないときは incomplete）
    // 版の違う既定 BREX に照合しなかったとき（issueMismatch）は、連鎖はあったので not-run ではなく incomplete
    const fmtIssue = (i: { issueNumber: string; inWork: string }) => `${i.issueNumber}-${i.inWork}`;
    const layerIssues: BrexLayerIssue[] = brexReport.layers
      .filter((l) => l.selection !== undefined)
      .map((l) => ({
        brex: formatDmc(l.brex.dmCode),
        ...(l.selection!.requested ? { requested: fmtIssue(l.selection!.requested) } : {}),
        ...(l.selection!.used ? { used: fmtIssue(l.selection!.used) } : {}),
        ...(l.selection!.requestedNotFound ? { requestedNotFound: true as const } : {}),
        ...(l.selection!.newerIssue ? { newerIssue: fmtIssue(l.selection!.newerIssue) } : {}),
        ...(l.selection!.inWork ? { inWork: true as const } : {}),
      }));
    const noLayerChecked =
      brexReport.layers.length === 0 &&
      brexReport.unresolved.length === 0 &&
      brexReport.issueMismatch === undefined;
    status.brex = {
      state: noLayerChecked
        ? 'not-run'
        : violationCount > 0
          ? 'violations'
          : brexReport.unresolved.length > 0 || skippedRules > 0 || brexReport.issueMismatch
            ? 'incomplete'
            : 'passed',
      layers: brexReport.layers.length,
      violationCount,
      unresolved: brexReport.unresolved.map((u) => formatDmc(u.dmCode)),
      manualChecks,
      skippedRules,
      ...(noLayerChecked
        ? {
            reason: noBrexDmRefReason(brexReport.noBrexDmRef),
            ...(brexReport.noBrexDmRef ? { noBrexDmRef: brexReport.noBrexDmRef } : {}),
          }
        : { defaultBrexReached: brexReport.defaultBrexReached }),
      ...(brexReport.issueMismatch
        ? {
            reason: `issue-mismatch: The document follows S1000D Issue ${brexReport.issueMismatch.documentIssue}, but its BREX chain leads to the default BREX of Issue ${brexReport.issueMismatch.brexIssue} (${formatDmc(brexReport.issueMismatch.dmCode)}). That layer was not checked: the default BREX of another issue cannot tell whether the document follows the rules of Issue ${brexReport.issueMismatch.documentIssue}.`,
            missingIssue: {
              needed: brexReport.issueMismatch.documentIssue,
              found: [brexReport.issueMismatch.brexIssue],
            },
            mismatchedDefaultBrex: formatDmc(brexReport.issueMismatch.dmCode),
          }
        : {}),
      ...(layerIssues.length > 0 ? { layerIssues } : {}),
    };
  } else {
    status.brex.reason = 'skipped';
  }

  // 4. 参照
  let refReport: ReferenceReport | undefined;
  if (options.references) {
    const csdb =
      options.references.csdb === undefined
        ? undefined
        : options.references.csdb instanceof CsdbIndex
          ? options.references.csdb
          : Array.isArray(options.references.csdb)
            ? CsdbIndex.fromDirs(options.references.csdb)
            : CsdbIndex.fromSource(options.references.csdb);
    const parsed = engine.parse(xml);
    // BREX の工程でたどれた層は、CSDB の外（既定 BREX は S1000D_SPEC_DIR）にあっても「見つかっている」ので、
    // その層を指す dmRef（brexDmRef など）を no-csdb / not-found の未解決にしない。BREX の工程を省いたときは渡さない
    const knownObjects: KnownObject[] = (brexReport?.layers ?? []).map((l) => ({
      kind: 'brex' as const,
      dmCode: l.brex.dmCode,
      ...(l.brex.issueInfo ? { issueInfo: l.brex.issueInfo } : {}),
    }));
    refReport = resolveReferences(collectReferences(parsed.document, engine), {
      csdb,
      knownObjects,
    });
    // 仕様書（モデル識別コード S1000D）への dmRef は CSDB に無いのが通常なので、未解決の数には入れず別に数える
    const specification = refReport.unresolved.filter((u) =>
      isSpecificationReference(u.reference),
    ).length;
    const unresolvedCount = refReport.unresolved.length - specification;
    status.references = {
      state: unresolvedCount > 0 ? 'unresolved' : 'resolved',
      checked: refReport.checked,
      unresolvedCount,
      ...(specification > 0 ? { specificationReferences: specification } : {}),
    };
  } else {
    status.references.reason = 'skipped';
  }

  return { status, info, schema, brex: brexReport, references: refReport };
}
