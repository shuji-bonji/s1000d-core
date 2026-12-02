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
import { compareIssueInfo } from '../issue-rules.js';
import type { DmCode, DmRef, IssueInfo } from '../types.js';
import type { XmlEngine } from '../xml/engine.js';
import { defaultXmlEngine } from '../xml/xmldom-fontoxpath.js';
import { checkAgainstBrexLayer } from './check.js';
import type {
  BrexCheckReport,
  BrexDocument,
  BrexIssueMismatch,
  BrexIssueSelection,
  NoBrexDmRef,
} from './types.js';

/**
 * 参照（`brexDmRef` の `dmRef`）から BREX を探して返す。見つからなければ undefined。
 * `ref.issueInfo` があるときは、その発行番号の BREX を返し、無ければほかの版（発行番号のいちばん大きいもの）を返す。
 * どの版を返したかは、返した BREX の `issueInfo` で分かる
 */
export type BrexResolver = ((
  ref: DmRef,
) => BrexDocument | undefined | Promise<BrexDocument | undefined>) & {
  /**
   * その DMC の BREX として置かれている版の一覧（順は問わない）。
   * あれば、連鎖をたどる側が「照合に使った版より新しい版がある」ことを知らせるのに使う。無ければ知らせない
   */
  availableIssues?: (dmCode: DmCode) => IssueInfo[] | Promise<IssueInfo[]>;
};

export interface BrexChain {
  /** 対象に近い層から順に並ぶ */
  layers: BrexDocument[];
  /** `layers` と同じ並びで、各層を `brexDmRef` からどの発行番号で選んだか */
  selections: BrexIssueSelection[];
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
 * 最初の参照から連鎖をたどる。参照に発行番号（`issueInfo`）があれば、解決器はその版の BREX を返す。
 * その版が無ければほかの版を返すので、連鎖は止めずに `selections[].requestedNotFound` で知らせる（#37）。
 * 自己参照（既定 BREX）、既に訪れた BREX（循環）、解決できない参照、文書と版の違う既定 BREX のいずれかで止まる。
 */
export async function resolveBrexChain(
  first: DmRef | undefined,
  resolve: BrexResolver,
  options: ResolveBrexChainOptions = {},
): Promise<BrexChain> {
  const layers: BrexDocument[] = [];
  const selections: BrexIssueSelection[] = [];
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
    selections.push(await selectionOf(ref, brex, resolve));
    const next = brex.brexDmRef;
    if (!next || sameDmc(next.dmCode, brex.dmCode) || sameDmc(next.dmCode, ref.dmCode)) break; // 終端
    ref = next;
  }
  return {
    layers,
    selections,
    unresolved,
    defaultBrexReached: layers.some((l) => isDefaultBrexDmc(l.dmCode)),
    ...(issueMismatch ? { issueMismatch } : {}),
  };
}

/**
 * 参照が指した発行番号と、解決器が返した BREX の発行番号を比べる（#37）。
 * 発行番号は数として比べる（`004` と `4` は同じ）。
 */
async function selectionOf(
  ref: DmRef,
  brex: BrexDocument,
  resolve: BrexResolver,
): Promise<BrexIssueSelection> {
  const used = brex.issueInfo;
  const out: BrexIssueSelection = {};
  if (ref.issueInfo) out.requested = ref.issueInfo;
  if (used) out.used = used;
  if (ref.issueInfo && (!used || compareIssueInfo(ref.issueInfo, used) !== 0)) {
    out.requestedNotFound = true;
  }
  if (used) {
    const n = Number(used.inWork);
    if (Number.isNaN(n) ? used.inWork !== '00' : n !== 0) out.inWork = true;
    if (resolve.availableIssues) {
      let newest: IssueInfo | undefined;
      for (const i of await resolve.availableIssues(brex.dmCode)) {
        if (compareIssueInfo(i, used) > 0 && (!newest || compareIssueInfo(i, newest) > 0))
          newest = i;
      }
      if (newest) out.newerIssue = newest;
    }
  }
  return out;
}

/**
 * 対象の brexDmRef から連鎖をたどり、すべての層に照合する。
 * 対象のルートは `dmodule`・`pm`・`comment`・`dml`・`ddn`・`dataUpdateFile`（UPF）・`icnMetadataFile`（IMF）・
 * `scormContentPackage` のどれでもよい（状態部の `brexDmRef` を読む）。
 * 照合した層が 1 つも無いとき、`passed` は false。`brexDmRef` が無かったときは `noBrexDmRef` に区分が入る。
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
  const documentIssue = parseSchemaLocation(info.schemaLocation).issue;
  const firstRef = readBrexDmRefOf(parsed.document, engine);
  const chain = await resolveBrexChain(firstRef, resolve, { documentIssue });
  // brexDmRef が無いとき、それが XSD の認める省略か、置く場所が無いのか、欠けているのかを分ける（#39）
  const rootName = parsed.document.documentElement?.nodeName;
  const noBrexDmRef: NoBrexDmRef | undefined =
    firstRef !== undefined
      ? undefined
      : rootName === 'icnMetadataFile'
        ? 'optional'
        : rootName !== 'dmodule' &&
            documentIssue !== undefined &&
            sameBaseIssue(documentIssue, '4.0')
          ? 'not-in-schema'
          : 'missing';
  const layers = [...chain.layers, ...(options.extraLayers ?? [])];
  const nonDm = readNonDmIdent(parsed.document, engine);
  const reports = layers.map((b, i) => {
    const report = checkAgainstBrexLayer(parsed.document, b, info.schemaLocation, engine);
    const selection = chain.selections[i]; // extraLayers の分には無い
    return selection ? { ...report, selection } : report;
  });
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
    ...(noBrexDmRef ? { noBrexDmRef } : {}),
    passed:
      reports.length > 0 &&
      chain.unresolved.length === 0 &&
      chain.issueMismatch === undefined &&
      reports.every((r) => r.violations.length === 0 && r.skipped.length === 0),
  };
}
