/**
 * 文書の版と XSD の版にかかわる注記（shuji-bonji/s1000d-stack#33）。
 *
 * verify・writer・reader の 3 つの MCP サーバーが、同じ文を `_notes` に入れるために core に置く。
 * - 文書の版と違う版の XSD しか無い: 検証していないこと、足りない版、配布物を入手して置くまでの操作
 * - 版を比べられないまま検証した: 使った XSD が文書の版のものか確かめられていないこと
 */
import { SPEC_DIR_ENV } from '../stack-config.js';
import type { VerificationStatus } from './types.js';

/**
 * S1000D の配布物の入手先。https://s1000d.org/ の「S1000D Downloads」のリンク先（2026-11-30 に確かめた）。
 * 配布物は再配布できない（D-03）ので、利用者が入手する
 */
export const S1000D_DOWNLOADS_URL = 'https://users.s1000d.org/';

/**
 * 足りない版の配布物を入手して置くまでの操作を、1 つの文にして返す。
 * `needed` は足りない版（"4.0" など）。`specDir` は今の配布物の場所（分かるときだけ）
 */
export function missingIssueHowTo(needed: string[], specDir?: string): string {
  const issues = needed.map((n) => `Issue ${n}`).join(', ');
  return (
    `To validate: (1) download the S1000D ${issues} distribution from S1000D Downloads (${S1000D_DOWNLOADS_URL}, linked from https://s1000d.org/); ` +
    `(2) extract its "XML Schema Package" zip into a folder under ${SPEC_DIR_ENV}${specDir ? `=${specDir}` : ''} — distributions of several issues can sit side by side, and the issue is read from brex.xsd, not from folder names; ` +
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
