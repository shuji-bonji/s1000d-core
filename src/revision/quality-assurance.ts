/**
 * 識別・状態部の `qualityAssurance` を読む・書き換える。
 *
 * 設計: s1000d-stack の docs/design/core-release-issue.md、DECISIONS D-44（RL-4・RL-5）。
 *
 * - 書ける形は、`unverified` か、`firstVerification`（その後に `secondVerification` を置ける）のどちらか
 *   （Issue 4.0〜7 の XSD の `qualityAssuranceElemType`）
 * - 検証したという事実は作らない。呼ぶ側が渡した形だけを書く
 * - 書かれている形が渡された形と同じなら、文字列を変えない
 */
import type { Element, Node } from '../xml/engine.js';
import type { ElementRange, TextSplice } from '../xml/ranges.js';
import type { QualityAssuranceInput, QualityAssuranceState, VerificationType } from './types.js';

const ELEMENT_NODE = 1;
const isElement = (n: Node | null | undefined): n is Element => !!n && n.nodeType === ELEMENT_NODE;
const childElements = (el: Element): Element[] =>
  Array.from(el.childNodes).filter((c) => isElement(c)) as unknown as Element[];

export const VERIFICATION_TYPES: readonly VerificationType[] = ['tabtop', 'onobject', 'ttandoo'];

/** `dmStatus`（PM は `pmStatus`）の直下の `qualityAssurance`（文書の順） */
export function qualityAssuranceElementsOf(status: Element): Element[] {
  return childElements(status).filter((c) => c.nodeName === 'qualityAssurance');
}

/** 書かれている形を、そのまま返す */
export function readQualityAssurance(el: Element): QualityAssuranceState {
  const kids = childElements(el);
  const first = kids.find((c) => c.nodeName === 'firstVerification');
  const second = kids.find((c) => c.nodeName === 'secondVerification');
  const state: QualityAssuranceState = {
    unverified: kids.some((c) => c.nodeName === 'unverified'),
  };
  const firstType = first?.getAttribute('verificationType');
  const secondType = second?.getAttribute('verificationType');
  if (first) state.first = firstType ?? '';
  if (second) state.second = secondType ?? '';
  return state;
}

/** 入力の形として受け付けられるか。受け付けられないときは、理由の文を返す */
export function checkQualityAssuranceInput(
  input: unknown,
  allowed: { keep: boolean; verified: boolean },
): string | undefined {
  const choices = [
    '"unverified"',
    ...(allowed.verified ? ['{ first: "tabtop" | "onobject" | "ttandoo", second?: … }'] : []),
    ...(allowed.keep ? ['"keep"'] : []),
  ].join(', ');
  if (input === 'unverified') return undefined;
  if (input === 'keep' && allowed.keep) return undefined;
  if (allowed.verified && input !== null && typeof input === 'object' && !Array.isArray(input)) {
    const o = input as Record<string, unknown>;
    const unknown = Object.keys(o).filter((k) => k !== 'first' && k !== 'second');
    if (unknown.length > 0) return `qualityAssurance has unknown member(s): ${unknown.join(', ')}.`;
    if (!VERIFICATION_TYPES.includes(o.first as VerificationType))
      return 'qualityAssurance.first must be "tabtop", "onobject" or "ttandoo" (the verificationType of firstVerification).';
    if (o.second !== undefined && !VERIFICATION_TYPES.includes(o.second as VerificationType))
      return 'qualityAssurance.second must be "tabtop", "onobject" or "ttandoo" (the verificationType of secondVerification).';
    return undefined;
  }
  return `qualityAssurance must be one of: ${choices}. It is never chosen for you.`;
}

const sameState = (
  state: QualityAssuranceState,
  input: Exclude<QualityAssuranceInput, 'keep'>,
): boolean =>
  input === 'unverified'
    ? state.unverified && state.first === undefined && state.second === undefined
    : !state.unverified && state.first === input.first && state.second === input.second;

const inner = (input: Exclude<QualityAssuranceInput, 'keep'>): string =>
  input === 'unverified'
    ? '<unverified/>'
    : `<firstVerification verificationType="${input.first}"/>` +
      (input.second ? `<secondVerification verificationType="${input.second}"/>` : '');

/**
 * `qualityAssurance` の中身を、渡された形に書き換える操作を返す。
 * 書かれている形が同じなら、`splice` は無く、`applyToDom` は何もしない。
 */
export function planQualityAssurance(
  xml: string,
  range: ElementRange,
  el: Element,
  input: Exclude<QualityAssuranceInput, 'keep'>,
): { changed: boolean; splice?: TextSplice; applyToDom: () => void } {
  if (sameState(readQualityAssurance(el), input)) return { changed: false, applyToDom: () => {} };
  const text = inner(input);
  const splice: TextSplice = range.selfClosing
    ? {
        pos: range.start,
        del: range.end - range.start,
        ins: `${xml.slice(range.start, range.end).replace(/\s*\/>$/, '>')}${text}</${range.name}>`,
      }
    : { pos: range.openEnd, del: range.closeStart - range.openEnd, ins: text };
  const applyToDom = () => {
    while (el.firstChild) el.removeChild(el.firstChild);
    const d = el.ownerDocument as unknown as { createElement(name: string): Element };
    const add = (name: string, verificationType?: string) => {
      const child = d.createElement(name);
      if (verificationType) child.setAttribute('verificationType', verificationType);
      el.appendChild(child as never);
    };
    if (input === 'unverified') add('unverified');
    else {
      add('firstVerification', input.first);
      if (input.second) add('secondVerification', input.second);
    }
  };
  return { changed: true, splice, applyToDom };
}
