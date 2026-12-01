/**
 * 文書の版と XSD の版にかかわる注記（shuji-bonji/s1000d-stack#33）。
 *
 * verify・writer・reader の 3 つの MCP サーバーが、同じ文を `_notes` に入れるために core に置く。
 * - 文書の版と違う版の XSD しか無い: 検証していないこと、足りない版、配布物を入手して置くまでの操作
 * - 版を比べられないまま検証した: 使った XSD が文書の版のものか確かめられていないこと
 */
import { baseIssueOfPatch } from '../schema-location.js';
import { SPEC_DIR_ENV } from '../stack-config.js';
import type { VerificationStatus } from './types.js';

/**
 * S1000D の配布物の入手先。https://s1000d.org/ の「S1000D Downloads」のリンク先（2026-11-30 に確かめた）。
 * 配布物は再配布できない（D-03）ので、利用者が入手する
 */
export const S1000D_DOWNLOADS_URL = 'https://users.s1000d.org/';

/**
 * 足りない版の配布物を入手して置くまでの操作を、1 つの文にして返す。
 * `needed` は足りない版（"4.0" など）。`specDir` は今の配布物の場所（分かるときだけ）。
 * パッチの版（"4.0.2"・"4.1.A"）の XSD は、元の版の配布物の「Patches」の中にあるので、そのことを書く
 */
export function missingIssueHowTo(needed: string[], specDir?: string): string {
  const issues = needed.map((n) => `Issue ${n}`).join(', ');
  const plain = needed.filter((n) => !baseIssueOfPatch(n));
  const patches = needed.flatMap((n) => {
    const base = baseIssueOfPatch(n);
    return base ? [{ patch: n, base }] : [];
  });
  const downloads = [...new Set([...plain, ...patches.map((p) => p.base)])]
    .map((n) => `Issue ${n}`)
    .join(', ');
  const under = `a folder under ${SPEC_DIR_ENV}${specDir ? `=${specDir}` : ''}`;
  const extract = [
    ...(plain.length > 0
      ? [
          `extract the "XML Schema Package" zip of ${plain.map((n) => `Issue ${n}`).join(', ')} into ${under}`,
        ]
      : []),
    ...patches.map(
      (p) =>
        `Issue ${p.patch} is a patch of Issue ${p.base}, and its schemas are a different issue from the schemas of Issue ${p.base} itself: extract the schemas (xml_schema_flat/) of Patch ${p.patch} from the "Patches" of the Issue ${p.base} distribution into ${under}`,
    ),
  ].join('; ');
  return (
    `To validate: (1) download the S1000D ${downloads} distribution from S1000D Downloads (${S1000D_DOWNLOADS_URL}, linked from https://s1000d.org/); ` +
    `(2) ${extract} — distributions of several issues can sit side by side, and the issue is read from brex.xsd, not from folder names; ` +
    `(3) call list_schemas of s1000d-verify-mcp and confirm that ${issues} is listed; (4) run this tool again.`
  );
}

/** `VerificationStatus.schema` から、版にかかわる注記を作る。当てはまらなければ空 */
export function schemaIssueNotes(schema: VerificationStatus['schema'], specDir?: string): string[] {
  if (schema.state === 'schema-not-found' && schema.missingIssue) {
    const { needed, found } = schema.missingIssue;
    return [
      `XSD validation was NOT run: the document follows S1000D Issue ${needed}, but only Issue ${found.join(', ') || '(unknown)'} schemas were found. This is not a pass, and an XSD of another issue is not used as a substitute. Tell the user that the Issue ${needed} schemas are missing. ${missingIssueHowTo([needed], specDir)}`,
    ];
  }
  if ((schema.state === 'valid' || schema.state === 'invalid') && schema.issueNotCompared) {
    const why =
      schema.issueNotCompared === 'document'
        ? 'the document does not say which issue it follows (no S1000D_<issue> in xsi:noNamespaceSchemaLocation)'
        : schema.issueNotCompared === 'schema'
          ? 'the issue of the XSD could not be read from brex.xsd'
          : 'neither the issue of the document nor the issue of the XSD could be read';
    return [
      `XSD: the issue of the document and the issue of the XSD were not compared, because ${why}. The XSD at ${schema.xsdPath ?? '(unknown)'} was used. "${schema.state}" here does not show that this XSD is the one for the document's issue; ask the user which issue the document follows.`,
    ];
  }
  return [];
}

/**
 * `VerificationStatus.brex` から、既定 BREX にかかわる注記を作る（shuji-bonji/s1000d-stack#34）。当てはまらなければ空。
 * - 連鎖の中の既定 BREX の版が文書の版と違い、その層に照合していない（`missingIssue`）
 * - 連鎖が既定 BREX に届かずに終わり、既定 BREX の決まりには照合していない（`defaultBrexReached` が false）
 * 見つからない BREX があるとき（`unresolved`）は、そちらの知らせで足りるので、2 つ目は書かない
 */
export function brexIssueNotes(brex: VerificationStatus['brex']): string[] {
  return [...defaultBrexNotes(brex), ...brexLayerIssueNotes(brex)];
}

/**
 * `VerificationStatus.brex.layerIssues` から、BREX の発行番号にかかわる注記を作る（shuji-bonji/s1000d-stack#37）。
 * 当てはまる層ごとに 1 つ。当てはまらなければ空。
 * - `brexDmRef` が指した版が無く、別の版で照合した（`requestedNotFound`）
 * - 照合に使った版より新しい版が CSDB にある（`newerIssue`）
 * - 作業中の版の BREX で照合した（`inWork`）
 */
function brexLayerIssueNotes(brex: VerificationStatus['brex']): string[] {
  const notes: string[] = [];
  for (const l of brex.layerIssues ?? []) {
    const used = l.used ?? '(unknown issue)';
    if (l.requestedNotFound) {
      notes.push(
        `BREX: the brexDmRef names issue ${l.requested} of ${l.brex}, but that issue was not found. Issue ${used} was used instead, so "${brex.state}" is the result against issue ${used}, not against the issue the document names. Tell the user which issue was named and which was used. Do not change the brexDmRef on your own.`,
      );
    } else if (l.newerIssue) {
      notes.push(
        `BREX: ${l.brex} was checked at issue ${used}${l.requested ? ', the issue named by the brexDmRef' : ''}. A newer issue (${l.newerIssue}) of this BREX is also in the CSDB and was NOT used. "${brex.state}" does not show that the document follows the rules of the newer issue. Tell the user; whether the brexDmRef should name the newer issue is the project's decision.`,
      );
    }
    if (l.inWork) {
      notes.push(
        `BREX: ${l.brex} was checked at issue ${used}, which is an in-work issue (inWork is not "00"). Its rules are not released and can still change. Tell the user that the check used an in-work BREX.`,
      );
    }
  }
  return notes;
}

function defaultBrexNotes(brex: VerificationStatus['brex']): string[] {
  if (brex.missingIssue) {
    const { needed, found } = brex.missingIssue;
    return [
      `BREX: the default BREX layer was NOT checked. The document follows S1000D Issue ${needed}, but its BREX chain leads to the default BREX of Issue ${found.join(', ')}${brex.mismatchedDefaultBrex ? ` (${brex.mismatchedDefaultBrex})` : ''}. A default BREX holds the rules of its own issue, so it is not used for a document of another issue; this is not a pass. The brexDmRef of the document, or of a BREX in its chain, names the default BREX of another issue. Tell the user which default BREX the chain leads to and which issue the document follows. Which BREX a document follows is the project's decision: do not change a brexDmRef on your own.`,
    ];
  }
  if (
    brex.defaultBrexReached === false &&
    brex.unresolved.length === 0 &&
    brex.layers > 0 &&
    (brex.state === 'passed' || brex.state === 'violations' || brex.state === 'incomplete')
  ) {
    return [
      `BREX: the BREX chain of this document does not reach an S1000D default BREX (the last BREX refers to itself or to no BREX). The ${brex.layers} layer(s) in the chain were checked; the rules of the S1000D default BREX were not. "${brex.state}" covers only the layers checked. Tell the user that the default BREX was not part of the check.`,
    ];
  }
  return [];
}
