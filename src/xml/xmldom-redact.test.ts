import { describe, expect, it } from 'vitest';
import { XmlParseError } from './engine.js';
import { XmldomFontoxpathEngine, redactXmlParseMessage } from './xmldom-fontoxpath.js';

const engine = new XmldomFontoxpathEngine();

/** 解析の誤りの文と issues をまとめて 1 つの文字列にする */
function failureText(xml: string): string {
  try {
    engine.parse(xml);
  } catch (e) {
    if (e instanceof XmlParseError) return JSON.stringify({ m: e.message, i: e.issues });
    throw e;
  }
  return '';
}

describe('XML でないファイルの中身を、誤りの文に入れない', () => {
  it('先頭が < でない文字列は解析せずに断る', () => {
    const text = failureText('API_KEY=PROBE_SECRET_1 <notxml attr\n& more PROBE_SECRET_2');
    expect(text).toMatch(/Not an XML document/);
    expect(text).not.toContain('PROBE_SECRET');
  });

  it('JSON・空白で始まるテキストも同じ', () => {
    expect(failureText('{"PROBE_SECRET":"v"}')).not.toContain('PROBE_SECRET');
    expect(failureText('\n\n  PROBE_SECRET <x>')).not.toContain('PROBE_SECRET');
  });

  it('文書要素の後ろの文字列は、文字数だけにする', () => {
    const text = failureText('<a/>PROBE_SECRET_TAIL <b/>');
    expect(text).not.toContain('PROBE_SECRET');
  });

  it('BOM と空白の後ろの < は XML として読む', () => {
    expect(() => engine.parse('﻿  <a>ok</a>')).not.toThrow();
  });

  it('タグ名の食い違いなど、短い引用は残す', () => {
    expect(failureText('<para>x</step>')).toContain('\\"para\\"');
  });
});

describe('redactXmlParseMessage', () => {
  it('長い引用は 64 文字で切る', () => {
    const long = 'x'.repeat(200);
    const out = redactXmlParseMessage(`attribute "${long}" missed value!!`);
    expect(out).toContain(`"${'x'.repeat(64)}…"`);
    expect(out).not.toContain('x'.repeat(65));
  });

  it('文書要素の外の文字列は文字数だけにする', () => {
    expect(redactXmlParseMessage("Unexpected content outside root element: 'abc def'")).toBe(
      'Unexpected content outside root element (7 characters)',
    );
  });
});
