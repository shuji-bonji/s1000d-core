/**
 * BREX の連鎖（プロジェクト → 組織 → … → 既定 BREX）をたどる。
 *
 * - 各データモジュールは brexDmRef で BREX を 1 つ参照する（Chap 4.10.2 Para 2.1）
 * - BREX は自分の brexDmRef で上位の BREX を参照する。既定 BREX は自分自身を参照し、連鎖の終端になる（Chap 4.10.3）
 * - 照合は各層に個別に行う（Chap 7.9）
 */
import { formatDmc, isDefaultBrexDmc, sameDmc } from '../dmc.js';
import { readBrexDmRefOf, readDataModuleInfo, readNonDmIdent } from '../data-module.js';
import { parseSchemaLocation, sameBaseIssue } from '../schema-location.js';
import type { DmRef } from '../types.js';
import type { XmlEngine } from '../xml/engine.js';
import { defaultXmlEngine } from '../xml/xmldom-fontoxpath.js';
import { checkAgainstBrexLayer } from './check.js';
import type { BrexCheckReport, BrexDocument, BrexIssueMismatch } from './types.js';

/** DMC から BREX を探して返す。見つからなければ undefined。 */
export type BrexResolver = (
  ref: DmRef,
) => BrexDocument | undefined | Promise<BrexDocument | undefined>;

export interface BrexChain {
  /** 対象に近い層から順に並ぶ */
  layers: BrexDocument[];
  /** 見つからなかった参照 */
  unresolved: DmRef[];
  /** `layers` の中に、S1000D の既定 BREX があるか */
  defaultBrexReached: boolean;
  /** 連鎖の中の既定 BREX の版が `documentIssue` と違ったので、`layers` に入れなかったときだけ付く */
  issueMismatch?: BrexIssueMismatch;
}

export interface ResolveBrexChainOptions {
  /**
   * 対象の文書の S1000D の版。渡すと、連鎖の中の既定 BREX の版（その BREX の `specIssue`）と比べ、
   * パッチを外した元の版が違えば、その既定 BREX を `layers` に入れずに `issueMismatch` を返す。
   * 既定 BREX の版が読めないときと、既定 BREX でない BREX（プロジェクトの BREX など）は比べない
   */
  documentIssue?: string;
}

const MAX_DEPTH = 16;

/**
 * 最初の参照から連鎖をたどる。
 * 自己参照（既定 BREX）、既に訪れた BREX（循環）、解決できない参照、文書と版の違う既定 BREX のいずれかで止まる。
 */
export async function resolveBrexChain(
  first: DmRef | undefined,
  resolve: BrexResolver,
  options: ResolveBrexChainOptions = {},
): Promise<BrexChain> {
  const layers: BrexDocument[] = [];
  const unresolved: DmRef[] = [];
  let issueMismatch: BrexIssueMismatch | undefined;
  const visited = new Set<string>();
  let ref = first;
  while (ref && layers.length < MAX_DEPTH) {
    const key = formatDmc(ref.dmCode);
    if (visited.has(key)) break; // 循環（参照の繰り返し）
    visited.add(key);
    const brex = await resolve(ref);
    if (!brex) {
      unresolved.push(ref);
      break;
    }
    // 解決器が返した BREX の DMC が参照と違っても（ファイル名と中身の不一致など）、同じ文書を 2 度は載せない
    if (layers.some((l) => sameDmc(l.dmCode, brex.dmCode))) break;
    // 既定 BREX は、その版の仕様書の決まりを書いたもの（Chap 4.10.3）。文書と版の違う既定 BREX に通っても、
    // 文書の版の決まりに沿っていることは分からないので、照合しない（XSD の D-45 と同じ考え方。#34）
    if (
      options.documentIssue !== undefined &&
      brex.specIssue !== undefined &&
      isDefaultBrexDmc(brex.dmCode) &&
      !sameBaseIssue(brex.specIssue, options.documentIssue)
    ) {
      issueMismatch = {
        documentIssue: options.documentIssue,
        brexIssue: brex.specIssue,
        dmCode: brex.dmCode,
        ...(brex.issueInfo ? { issueInfo: brex.issueInfo } : {}),
      };
      break;
    }
    layers.push(brex);
    const next = brex.brexDmRef;
    if (!next || sameDmc(next.dmCode, brex.dmCode) || sameDmc(next.dmCode, ref.dmCode)) break; // 終端
    ref = next;
  }
  return {
    layers,
    unresolved,
    defaultBrexReached: layers.some((l) => isDefaultBrexDmc(l.dmCode)),
    ...(issueMismatch ? { issueMismatch } : {}),
  };
}

/**
 * 対象の brexDmRef から連鎖をたどり、すべての層に照合する。
 * 対象のルートは `dmodule`（dmStatus）・`pm`（pmStatus）・`comment`（commentStatus）のどれでもよい。
 * `extraLayers` を渡すと、対象が参照していない BREX にも照合できる（Chap 7.9 の注記）。
 * 連鎖の中の既定 BREX の版が、対象の版（`xsi:noNamespaceSchemaLocation`）と違うときは、その層に照合せず、
 * `issueMismatch` を返す。`extraLayers` は呼ぶ側が名指しした層なので、版を比べずに照合する。
 */
export async function checkAgainstBrexChain(
  xml: string,
  resolve: BrexResolver,
  options: { extraLayers?: BrexDocument[]; engine?: XmlEngine } = {},
): Promise<BrexCheckReport> {
  const engine = options.engine ?? defaultXmlEngine;
  const info = readDataModuleInfo(xml, engine);
  const parsed = engine.parse(xml);
  const chain = await resolveBrexChain(readBrexDmRefOf(parsed.document, engine), resolve, {
    documentIssue: parseSchemaLocation(info.schemaLocation).issue,
  });
  const layers = [...chain.layers, ...(options.extraLayers ?? [])];
  const nonDm = readNonDmIdent(parsed.document, engine);
  const reports = layers.map((b) =>
    checkAgainstBrexLayer(parsed.document, b, info.schemaLocation, engine),
  );
  return {
    target: {
      dmCode: info.identAndStatus?.dmCode,
      ...(nonDm.pmCode ? { pmCode: nonDm.pmCode } : {}),
      ...(nonDm.commentCode ? { commentCode: nonDm.commentCode } : {}),
      schemaLocation: info.schemaLocation,
      schemaName: info.schemaName,
    },
    layers: reports,
    unresolved: chain.unresolved,
    defaultBrexReached: layers.some((l) => isDefaultBrexDmc(l.dmCode)),
    ...(chain.issueMismatch ? { issueMismatch: chain.issueMismatch } : {}),
    passed:
      chain.unresolved.length === 0 &&
      chain.issueMismatch === undefined &&
      reports.every((r) => r.violations.length === 0 && r.skipped.length === 0),
  };
}
