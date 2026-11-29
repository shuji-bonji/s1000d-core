/**
 * 作業中の版を発行する。作業中の版（`inWork` が "00" でない）の XML から、発行済みの版の XML を作る。
 *
 * 設計: s1000d-stack の docs/design/core-release-issue.md、DECISIONS D-44（RL-1〜RL-9）。
 *
 * - `issueNumber` を 1 つ上げ、`inWork` を "00" にし、`issueDate` を入力の日付にする
 * - `issueType` は変えない。`new` のまま始めた 001-NN を発行するときだけ、入力の値にする
 * - `qualityAssurance` は入力のとおりにする（"keep" なら変えない）。検証したという事実は作らない
 * - 変更の印と `reasonForUpdate` は変えない（次の `startRevision` が取り除く）
 * - 発行すると既定 BREX の違反になる組は、発行後の版の番号で確かめて断る。
 *   条件は、対象の S1000D の版（`xsi:noNamespaceSchemaLocation` から読む）の既定 BREX に合わせる
 * - 元の文字列の、書き換える範囲だけを書き換える（`xml/ranges.ts`）
 * - DML と、ほかの DM・PM が持つ参照は変えない。削除と復帰の版は扱わない
 */
import { readDmCodeElement, readIssueInfo } from '../data-module.js';
import { formatDmcFileName } from '../dmc.js';
import { applySplices, descendantsAndSelf, signature, statusElementOf } from '../edit/edit.js';
import { compareIssues, isIssueString, parseSchemaLocation } from '../schema-location.js';
import type { Document, Element, Node, XmlEngine } from '../xml/engine.js';
import {
  rangeOfElement,
  rangesMatchDocument,
  scanElementRanges,
  setAttributeSplice,
  type TextSplice,
} from '../xml/ranges.js';
import { defaultXmlEngine } from '../xml/xmldom-fontoxpath.js';
import {
  checkQualityAssuranceInput,
  planQualityAssurance,
  qualityAssuranceElementsOf,
  readQualityAssurance,
} from './quality-assurance.js';
import type {
  QualityAssuranceInput,
  ReleaseIssueOptions,
  ReleaseIssueResult,
  ReleaseRefusal,
  ReleaseRefusalReason,
} from './types.js';

const ELEMENT_NODE = 1;
const isElement = (n: Node | null | undefined): n is Element => !!n && n.nodeType === ELEMENT_NODE;

const RELEASE_ISSUE_TYPES = ['changed', 'revised', 'status'];
const UNSUPPORTED_ISSUE_TYPES = [
  'deleted',
  'rinstate-changed',
  'rinstate-revised',
  'rinstate-status',
];

/**
 * 対象の S1000D の版ごとの条件（既定 BREX と XSD で確かめた値。設計文書の「7. Issue 4.0・4.1・4.2 との違い」）。
 * - Issue 4.0〜4.2: 変更の印を持てるのは `changed`・`rinstate-changed`。`issueNumber` は 3 桁
 * - Issue 7: `status`・`rinstate-status` も持てる（BREX-S1-00032・00036）。`issueNumber` は 3〜5 桁
 * - Issue 5.0・6 と、版を読めない文書: 確かめていない。Issue 7 の条件を使い、`notes` で知らせる
 */
interface IssueRules {
  markableIssueTypes: readonly string[];
  maxIssueNumber: number;
  /** この版の既定 BREX と XSD で確かめた条件か */
  checked: boolean;
}

function rulesFor(specIssue: string | undefined): IssueRules {
  if (specIssue && isIssueString(specIssue) && compareIssues(specIssue, '4.2') <= 0) {
    return {
      markableIssueTypes: ['changed', 'rinstate-changed'],
      maxIssueNumber: 999,
      checked: compareIssues(specIssue, '4.0') >= 0,
    };
  }
  return {
    markableIssueTypes: ['changed', 'rinstate-changed', 'status', 'rinstate-status'],
    maxIssueNumber: 99999,
    checked: specIssue === '7',
  };
}

/** 実在する日付の YYYY-MM-DD か */
function parseDate(value: unknown): { year: string; month: string; day: string } | undefined {
  if (typeof value !== 'string') return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d)
    return undefined;
  return { year: m[1], month: m[2], day: m[3] };
}

/** 発行番号の書き方: 999 までは 3 桁、それより大きければそのままの桁数（BREX-S1-00274・00275） */
const formatIssueNumber = (n: number) => String(n).padStart(3, '0');

export function releaseIssue(xml: string, options: ReleaseIssueOptions): ReleaseIssueResult {
  const engine: XmlEngine = options?.engine ?? defaultXmlEngine;
  const notes: string[] = [];
  const refusals: ReleaseRefusal[] = [];
  const fail = (extra: Partial<ReleaseIssueResult> = {}): ReleaseIssueResult => ({
    released: false,
    xml,
    refusals,
    ...extra,
    notes,
  });
  const refuse = (reason: ReleaseRefusalReason, message: string) => {
    refusals.push({ reason, message });
  };

  let doc: Document;
  try {
    doc = engine.parse(xml).document;
  } catch (e) {
    refuse('xml-not-well-formed', (e as Error).message);
    return fail();
  }
  const root = doc.documentElement!;
  const rootRange = scanElementRanges(xml);
  if (!rootRange || !rangesMatchDocument(rootRange, root)) {
    refuse(
      'ranges-unavailable',
      'The elements of the parsed document could not be matched to positions in the original text.',
    );
    return fail();
  }

  const issueInfoEl = engine.selectNodes('/*/identAndStatusSection/*/*/issueInfo', doc)[0];
  const status = statusElementOf(doc);
  const previousIssue = isElement(issueInfoEl) ? readIssueInfo(issueInfoEl) : undefined;
  if (!isElement(issueInfoEl) || !previousIssue || !status) {
    refuse('no-issue-info', 'The document has no issueInfo or no status element (dmStatus).');
    return fail();
  }
  const previousType = status.getAttribute('issueType') ?? undefined;
  const previous = {
    issueInfo: previousIssue,
    ...(previousType ? { issueType: previousType } : {}),
  };
  const specIssue = parseSchemaLocation(
    root.getAttribute('xsi:noNamespaceSchemaLocation') ??
      root.getAttribute('noNamespaceSchemaLocation'),
  ).issue;
  const rules = rulesFor(specIssue);
  const base = { previous, ...(specIssue ? { specIssue } : {}) };
  const label = `${previousIssue.issueNumber}-${previousIssue.inWork}`;

  if (previousIssue.inWork === '00') {
    refuse(
      'not-in-work',
      `The document is already a released issue (${label}). Only an in-work issue (inWork other than "00") is released; start one with startRevision.`,
    );
  }
  if (previousType && UNSUPPORTED_ISSUE_TYPES.includes(previousType)) {
    refuse(
      'unsupported-issue-type',
      `The issue type is "${previousType}". Releasing a deleted or reinstated data module is not supported.`,
    );
  }
  const currentNumber = /^\d+$/.test(previousIssue.issueNumber)
    ? Number(previousIssue.issueNumber)
    : undefined;
  if (currentNumber === undefined) {
    refuse('no-issue-info', `issueNumber "${previousIssue.issueNumber}" is not a number.`);
    return fail(base);
  }
  const nextNumber = currentNumber + 1;
  if (nextNumber > rules.maxIssueNumber) {
    refuse(
      'issue-number-overflow',
      `The next issue number (${nextNumber}) cannot be written: issueNumber has at most ${String(rules.maxIssueNumber).length} digits in the XSD of S1000D Issue ${specIssue ?? '7'}.`,
    );
  }

  const date = parseDate(options?.issueDate);
  if (!date) {
    refuse(
      'issue-date-input-error',
      'issueDate is required: a real calendar date in the form YYYY-MM-DD. What the issue date means (the date of release to the CSDB, a delivery cut-off date, …) is a project decision (BRDP-S1-00049), so it is never filled in for you.',
    );
  }
  const issueDateEl = engine.selectNodes('/*/identAndStatusSection/*/*/issueDate', doc)[0];
  if (!isElement(issueDateEl)) {
    refuse('no-issue-date', 'The document has no issueDate element in its address items.');
  }

  // issueType: 変えない。`new` のまま始めた 001-NN を発行するときだけ、入力で受け取る
  const needsIssueType = previousType === 'new' && nextNumber >= 2;
  let issueType = previousType;
  if (currentNumber === 0 && previousType !== undefined && previousType !== 'new') {
    refuse(
      'issue-type-input-error',
      `Issue ${label} is released as 001-00, the initial issue, whose issueType must be "new" (Chap 3.9.5.1); this document says "${previousType}". Correct the document first.`,
    );
  } else if (needsIssueType) {
    if (!RELEASE_ISSUE_TYPES.includes(options?.issueType as string)) {
      refuse(
        'issue-type-input-error',
        `issueType is required here: the in-work issue ${label} is "new", and from issue 002 onwards issueType must not be "new" (Chap 3.9.5.1). Give "changed", "revised" or "status". It is never chosen for you.`,
      );
    } else {
      issueType = options.issueType;
    }
  } else if (options?.issueType !== undefined) {
    refuse(
      'issue-type-input-error',
      `issueType is not changed on release (it is ${previousType ? `"${previousType}"` : 'not written'} on the in-work issue ${label}). It is taken as input only when an in-work issue that is still "new" is released as 002 or later. Omit issueType.`,
    );
  }

  // qualityAssurance
  const qaElements = qualityAssuranceElementsOf(status);
  const qaInput = options?.qualityAssurance as QualityAssuranceInput;
  const qaProblem = checkQualityAssuranceInput(qaInput, { keep: true, verified: true });
  if (qaProblem) {
    refuse(
      'quality-assurance-input-error',
      `${qaProblem} qualityAssurance is required on release; pass "keep" to leave the element as written.`,
    );
  } else if (qaInput !== 'keep') {
    if (qaElements.length === 0) {
      refuse(
        'no-quality-assurance',
        'The status element has no qualityAssurance element to write to. Pass "keep", or correct the document first.',
      );
    } else if (qaElements.length > 1) {
      refuse(
        'multiple-quality-assurance',
        `The status element has ${qaElements.length} qualityAssurance elements (one per applicability). Which of them to rewrite is not decided here: pass "keep" and edit them yourself.`,
      );
    }
  }

  // 発行後の版の番号で確かめる条件（対象の S1000D の版の既定 BREX に合わせる）
  const all = descendantsAndSelf(root);
  const marked = all.filter(
    (el) =>
      el.nodeName === 'changeInline' ||
      el.hasAttribute('changeType') ||
      el.hasAttribute('changeMark'),
  );
  const issueLabel = specIssue
    ? `S1000D Issue ${specIssue}`
    : 'S1000D Issue 7 (the issue of this document could not be read)';
  if (marked.length > 0 && !(issueType && rules.markableIssueTypes.includes(issueType))) {
    refuse(
      'change-marks-need-issue-type',
      `The document has change markup (${marked.length} element(s) with changeType / changeMark, or changeInline) and issueType is ${issueType ? `"${issueType}"` : 'not written'}. A released issue with change markup must be ${rules.markableIssueTypes.map((t) => `"${t}"`).join(', ')} under the default BREX of ${issueLabel}. Releasing it as it is would create a violation; nothing was changed.`,
    );
  }
  const reasonCount = all.filter((el) => el.nodeName === 'reasonForUpdate').length;
  if (
    root.nodeName === 'dmodule' &&
    nextNumber >= 2 &&
    issueType !== undefined &&
    issueType !== 'changed' &&
    reasonCount === 0
  ) {
    refuse(
      'reason-for-update-missing',
      `The released issue would be ${formatIssueNumber(nextNumber)}-00 with issueType "${issueType}" and no reasonForUpdate. From issue 002 onwards, a data module whose issueType is not "changed" needs at least one reasonForUpdate (default BREX, BREX-S1-00038). Add one with addReasonForUpdate, then release.`,
    );
  }
  if (refusals.length > 0 || !date || !isElement(issueDateEl)) return fail(base);

  const rangeOf = (el: Element) => {
    const r = rangeOfElement(rootRange, el);
    if (!r) throw new Error(`no range for <${el.nodeName}>`);
    return r;
  };
  const issueInfo = { issueNumber: formatIssueNumber(nextNumber), inWork: '00' };
  const splices: TextSplice[] = [];
  const issueInfoRange = rangeOf(issueInfoEl);
  splices.push(setAttributeSplice(xml, issueInfoRange, 'issueNumber', issueInfo.issueNumber));
  splices.push(setAttributeSplice(xml, issueInfoRange, 'inWork', issueInfo.inWork));
  const dateRange = rangeOf(issueDateEl);
  for (const name of ['year', 'month', 'day'] as const) {
    splices.push(setAttributeSplice(xml, dateRange, name, date[name]));
  }
  if (issueType !== previousType && issueType !== undefined) {
    splices.push(setAttributeSplice(xml, rangeOf(status), 'issueType', issueType));
  }
  const qaPlan =
    qaInput !== 'keep'
      ? planQualityAssurance(xml, rangeOf(qaElements[0]), qaElements[0], qaInput)
      : undefined;
  if (qaPlan?.splice) splices.push(qaPlan.splice);
  const out = applySplices(xml, splices);

  // DOM で同じ操作をして、結果を比べる
  issueInfoEl.setAttribute('issueNumber', issueInfo.issueNumber);
  issueInfoEl.setAttribute('inWork', issueInfo.inWork);
  for (const name of ['year', 'month', 'day'] as const) issueDateEl.setAttribute(name, date[name]);
  if (issueType !== previousType && issueType !== undefined)
    status.setAttribute('issueType', issueType);
  qaPlan?.applyToDom();
  (root as unknown as { normalize(): void }).normalize();
  let reparsed: Document;
  try {
    reparsed = engine.parse(out).document;
  } catch (e) {
    refuse('internal-mismatch', `The edited text is not well-formed: ${(e as Error).message}`);
    return fail(base);
  }
  (reparsed.documentElement as unknown as { normalize(): void }).normalize();
  if (signature(reparsed.documentElement!) !== signature(root)) {
    refuse(
      'internal-mismatch',
      'The edited text does not match the result of the same changes on the DOM. Nothing was applied.',
    );
    return fail(base);
  }

  const qualityAssurance = qaElements.map((el) => readQualityAssurance(el));
  notes.push(
    `Released ${label} as ${issueInfo.issueNumber}-${issueInfo.inWork}. The in-work issue is not changed: write the result under the new file name. Change markup and reasons for update were kept; they describe this issue and are removed when the next revision starts (startRevision).`,
  );
  notes.push(
    'Nothing else was changed: data management lists (DML) and references to this object from other data modules and publication modules still name the issue they named before. Check them with the reference check and the DML reconciliation.',
  );
  if (!rules.checked) {
    notes.push(
      specIssue
        ? `The conditions checked before release (issue types that may carry change markup, digits of issueNumber) were confirmed for S1000D Issue 4.0, 4.1, 4.2 and 7. For Issue ${specIssue}, the conditions of ${compareIssues(specIssue, '4.2') <= 0 ? 'Issue 4.x' : 'Issue 7'} were used; validate against the default BREX of that issue.`
        : 'The S1000D issue of this document could not be read from xsi:noNamespaceSchemaLocation; the conditions of Issue 7 were used for the checks before release.',
    );
  }
  if (qaInput === 'keep') {
    notes.push(
      qualityAssurance.length === 0
        ? 'qualityAssurance was kept as written: the status element has none.'
        : `qualityAssurance was kept as written (${qualityAssurance
            .map((q) =>
              q.unverified
                ? 'unverified'
                : `firstVerification ${q.first ?? '?'}${q.second !== undefined ? `, secondVerification ${q.second}` : ''}`,
            )
            .join(
              '; ',
            )}). When a data module is changed and needs re-verification, its QA status goes back to unverified (Chap 3.7, Para 2.3); "keep" states that what is written is still true for this issue.`,
    );
  }
  if (qualityAssurance.some((q) => q.unverified)) {
    notes.push(
      'The released issue is unverified. Whether unverified data modules may be exchanged is a project decision (BRDP-S1-00077).',
    );
  }
  if (issueType === undefined) {
    notes.push('The status element has no issueType attribute; none was added.');
  }
  if (issueType === 'changed' && marked.length === 0) {
    notes.push(
      'issueType is "changed" but the document has no change markup. "changed" is for an issue whose changes are indicated with change elements and attributes (Chap 3.9.5.1).',
    );
  }

  let fileName: string | undefined;
  if (root.nodeName === 'dmodule') {
    const dmCodeEl = engine.selectNodes(
      '/*/identAndStatusSection/dmAddress/dmIdent/dmCode',
      doc,
    )[0];
    const langEl = engine.selectNodes(
      '/*/identAndStatusSection/dmAddress/dmIdent/language',
      doc,
    )[0];
    const dmCode = isElement(dmCodeEl) ? readDmCodeElement(dmCodeEl) : undefined;
    const languageIsoCode = isElement(langEl) ? langEl.getAttribute('languageIsoCode') : null;
    const countryIsoCode = isElement(langEl) ? langEl.getAttribute('countryIsoCode') : null;
    if (dmCode?.ok) {
      fileName = formatDmcFileName({
        dmCode: dmCode.value,
        issueInfo,
        ...(languageIsoCode && countryIsoCode
          ? { language: { languageIsoCode, countryIsoCode } }
          : {}),
        extension: 'XML',
      });
    }
  }

  return {
    released: true,
    xml: out,
    refusals,
    ...base,
    issueInfo,
    ...(issueType ? { issueType } : {}),
    issueDate: `${date.year}-${date.month}-${date.day}`,
    ...(qualityAssurance.length > 0 ? { qualityAssurance } : {}),
    ...(fileName ? { fileName } : {}),
    notes,
  };
}
