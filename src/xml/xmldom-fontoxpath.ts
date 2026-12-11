/**
 * XmlEngine の実装: @xmldom/xmldom（DOM）＋ fontoxpath（XPath 3.1）。
 *
 * 2026-10-23 の実測（Issue 7 既定 BREX の objectPath 274 件 × Bike Samples 106 件）:
 * fontoxpath は 274 件すべてを構文解析・評価でき、xmldom の Document をそのまま文脈に取れる。
 * 純 XPath 1.0 の `xpath` パッケージは 2 件（XPath 2.0 構文 1 件、`not (` の空白 1 件）で失敗した。
 */
import { DOMParser } from '@xmldom/xmldom';
import type { Document, Node } from '@xmldom/xmldom';
import fontoxpath from 'fontoxpath';
import { XPathError, XmlParseError } from './engine.js';
import type { ParsedXml, XPathValue, XmlEngine, XmlParseIssue } from './engine.js';

const { evaluateXPath } = fontoxpath;

/** 先頭の BOM（U+FEFF）を取り除く。無ければそのまま返す */
export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** 誤りの文に残す、引用された文字列の長さの上限 */
const MAX_QUOTED = 64;

/**
 * xmldom の誤りの文から、文書の中身を取り除く。誤りの文はツールの応答に入るので、XML でないファイル
 * （設定ファイル・鍵など）をパスで渡されたときに、その中身が応答に出ないようにする。
 * - 文書要素の外の文字列（`Unexpected content outside root element: '…'`）は、文字数だけにする
 * - そのほかの引用（タグ名・属性名など）は MAX_QUOTED 文字までにする
 */
export function redactXmlParseMessage(message: string): string {
  return message
    .replace(
      /Unexpected content outside root element: '([\s\S]*)'/,
      (_m, text: string) => `Unexpected content outside root element (${text.length} characters)`,
    )
    .replace(/"([^"]*)"|'([^']*)'/g, (m, dq?: string, sq?: string) => {
      const inner = dq ?? sq ?? '';
      if (inner.length <= MAX_QUOTED) return m;
      const q = dq !== undefined ? '"' : "'";
      return `${q}${inner.slice(0, MAX_QUOTED)}…${q}`;
    });
}

/** 先頭（BOM と空白を除く）が `<` でない文字列は XML の文書ではない。xmldom に渡さずに断る */
const NOT_XML = 'Not an XML document: the first non-whitespace character is not "<"';

export class XmldomFontoxpathEngine implements XmlEngine {
  parse(xml: string): ParsedXml {
    const issues: XmlParseIssue[] = [];
    // XML でない入力（テキスト・JSON・鍵など）は、xmldom の誤りの文に中身が入るので、解析せずに断る
    if (!/^\s*</.test(stripBom(xml))) {
      issues.push({ level: 'fatalError', message: NOT_XML });
      throw new XmlParseError(NOT_XML, issues);
    }
    const parser = new DOMParser({
      onError: (level, message) => {
        issues.push({ level, message: redactXmlParseMessage(message) });
      },
    });
    let document: Document;
    try {
      // 先頭の BOM（U+FEFF）は文書の一部ではない（XML 1.0 の 4.3.3）。xmldom は BOM を文書要素の外の文字として
      // 断るので、渡す前に取り除く。元の文字列は変えない（範囲を求める側は `findRootStart` が BOM を読み飛ばす）。
      // 1 行目の列の番号は、BOM を除いた位置になる
      // xmldom 0.9 は致命的なエラーを onError に渡さず ParseError を投げる
      document = parser.parseFromString(stripBom(xml), 'text/xml') as Document;
    } catch (e) {
      const message = redactXmlParseMessage((e as Error).message);
      issues.push({ level: 'fatalError', message });
      throw new XmlParseError(message, issues);
    }
    const fatal = issues.filter((i) => i.level === 'fatalError');
    if (fatal.length > 0 || !document.documentElement) {
      throw new XmlParseError(fatal[0]?.message ?? 'XML has no document element', issues);
    }
    const internalSubset = document.doctype?.internalSubset ?? '';
    return {
      document,
      issues,
      hasEntityDeclarations: /<!ENTITY\s/.test(internalSubset),
    };
  }

  evaluate(expression: string, context: Node): XPathValue {
    // 1. まず節点集合として評価する。ANY_TYPE は属性を文字列に原子化してしまい、
    //    違反箇所（行番号・パス）を失うため、節点が得られるならそれを優先する。
    try {
      return evaluateXPath(expression, context, null, null, evaluateXPath.NODES_TYPE) as Node[];
    } catch {
      // 節点集合でない結果（真偽値・数値・文字列）か、構文エラー。次で判別する
    }
    try {
      // 2. ANY_TYPE: 原子値はそのまま返る。節点 1 つの結果は配列に包まれないので揃える
      const r: unknown = evaluateXPath(expression, context, null, null, evaluateXPath.ANY_TYPE);
      if (r !== null && typeof r === 'object' && !Array.isArray(r) && 'nodeType' in (r as object)) {
        return [r as Node];
      }
      return r as XPathValue;
    } catch (e) {
      throw new XPathError((e as Error).message, expression);
    }
  }

  selectNodes(expression: string, context: Node): Node[] {
    const r = this.evaluate(expression, context);
    return Array.isArray(r) ? r : [];
  }

  selectString(expression: string, context: Node): string | undefined {
    const r = this.evaluate(expression, context);
    if (r === null || r === undefined) return undefined;
    if (Array.isArray(r)) {
      const first = r[0];
      if (!first) return undefined;
      return first.textContent ?? undefined;
    }
    return String(r);
  }

  validateExpression(expression: string): { ok: true } | { ok: false; error: string } {
    try {
      // 文脈無しで評価すると、構文エラーは例外、文脈依存のエラー（XPDY0002）は構文が正しい証拠
      evaluateXPath(expression, null, null, null, evaluateXPath.ANY_TYPE);
      return { ok: true };
    } catch (e) {
      const message = (e as Error).message;
      if (/XPDY0002|XPST0008/.test(message)) return { ok: true };
      return { ok: false, error: message.split('\n')[0] };
    }
  }
}

/** 既定のエンジン。アプリケーション全体で 1 つ使い回せる（状態を持たない）。 */
export const defaultXmlEngine: XmlEngine = new XmldomFontoxpathEngine();
