import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BUILD_ISSUE,
  baseIssueOfPatch,
  sameBaseIssue,
  buildSchemaLocation,
  compareIssues,
  isIssueString,
  parseSchemaLocation,
} from './schema-location.js';

describe('buildSchemaLocation', () => {
  it('版を省くと Issue 7 の URL になる', () => {
    expect(DEFAULT_BUILD_ISSUE).toBe('7');
    expect(buildSchemaLocation('descript')).toBe(
      'http://www.s1000d.org/S1000D_7/xml_schema_flat/descript.xsd',
    );
  });
  it('ピリオドをハイフンに替える（4.2 → S1000D_4-2）', () => {
    expect(buildSchemaLocation('proced', '4.2')).toBe(
      'http://www.s1000d.org/S1000D_4-2/xml_schema_flat/proced.xsd',
    );
    expect(buildSchemaLocation('pm', '4.0.1')).toBe(
      'http://www.s1000d.org/S1000D_4-0-1/xml_schema_flat/pm.xsd',
    );
  });
  it('作った URL を parseSchemaLocation で読むと、元の版とスキーマ名に戻る', () => {
    for (const issue of ['7', '6', '5.0', '4.2', '4.1.A', '4.1', '4.0.2', '4.0']) {
      expect(parseSchemaLocation(buildSchemaLocation('fault', issue))).toEqual({
        schemaName: 'fault',
        issue,
      });
    }
  });
  it('版の書き方として読めないものは RangeError', () => {
    for (const bad of ['', '4-2', 'Issue 7', '4.', '.2', '7/../x', '4.1.a', '4.1.AB', 'A', '4.A.1'])
      expect(() => buildSchemaLocation('descript', bad)).toThrowError(RangeError);
  });
});

describe('parseSchemaLocation', () => {
  it('英字の付いたパッチの版を、元の版と区別して読む（S1000D_4-1-A → 4.1.A）', () => {
    expect(
      parseSchemaLocation('http://www.s1000d.org/S1000D_4-1-A/xml_schema_flat/brex.xsd'),
    ).toEqual({ schemaName: 'brex', issue: '4.1.A' });
    expect(
      parseSchemaLocation('http://www.s1000d.org/S1000D_4-1/xml_schema_flat/brex.xsd').issue,
    ).toBe('4.1');
    expect(
      parseSchemaLocation('http://www.s1000d.org/S1000D_4-0-2/xml_schema_flat/brex.xsd').issue,
    ).toBe('4.0.2');
    // 英字は大文字にそろえる。Windows のパスの区切りでも読む
    expect(parseSchemaLocation('C:\\xsd\\S1000D_4-1-a\\xml_schema_flat\\crew.xsd').issue).toBe(
      '4.1.A',
    );
  });
  it('区画がそこで終わらない英字は、パッチとして読まない', () => {
    expect(
      parseSchemaLocation('../S1000D_4-1-D_Bike-Samples/xml_schema_flat/descript.xsd').issue,
    ).toBe('4.1');
    expect(parseSchemaLocation('../S1000D_4-1-AB/xml_schema_flat/descript.xsd').issue).toBe('4.1');
  });
});

describe('isIssueString', () => {
  it('数字をピリオドで区切ったものと、その最後に英大文字 1 字のパッチが付いたものだけを通す', () => {
    expect(isIssueString('7')).toBe(true);
    expect(isIssueString('4.2')).toBe(true);
    expect(isIssueString('4.1.A')).toBe(true);
    expect(isIssueString('6.A')).toBe(true);
    expect(isIssueString('4.1.a')).toBe(false);
    expect(isIssueString('4.1.AB')).toBe(false);
    expect(isIssueString('A')).toBe(false);
    expect(isIssueString('4-2')).toBe(false);
    expect(isIssueString(7)).toBe(false);
    expect(isIssueString(undefined)).toBe(false);
  });
});

describe('compareIssues', () => {
  it('区切りごとに数として比べる', () => {
    const order = ['4.0', '4.0.1', '4.0.2', '4.1', '4.2', '5.0', '6', '7'];
    for (let i = 0; i < order.length - 1; i++) {
      expect(compareIssues(order[i]!, order[i + 1]!)).toBeLessThan(0);
      expect(compareIssues(order[i + 1]!, order[i]!)).toBeGreaterThan(0);
    }
    expect(compareIssues('4', '4.0')).toBe(0);
    expect(compareIssues('4.10', '4.9')).toBeGreaterThan(0);
    expect(() => compareIssues('4-2', '7')).toThrowError(RangeError);
  });
  it('英字の付いたパッチの版は、元の版の後、次の版の前になる', () => {
    const order = [
      '4.0.2',
      '4.1',
      '4.1.A',
      '4.1.B',
      '4.1.E',
      '4.2',
      '4.2.A',
      '5.0',
      '6',
      '6.A',
      '7',
    ];
    for (let i = 0; i < order.length - 1; i++) {
      expect(compareIssues(order[i]!, order[i + 1]!)).toBeLessThan(0);
      expect(compareIssues(order[i + 1]!, order[i]!)).toBeGreaterThan(0);
    }
    expect(compareIssues('4.1.A', '4.1.A')).toBe(0);
    expect(compareIssues('4.1', '4.1.A')).not.toBe(0);
    // 数字の部分を先に比べる。"6.A" は "6.0.A" と同じで、"6.1" より前
    expect(compareIssues('6.A', '6.0.A')).toBe(0);
    expect(compareIssues('6.A', '6.1')).toBeLessThan(0);
  });
});

describe('baseIssueOfPatch', () => {
  it('パッチの版から元の版を返し、パッチでなければ undefined を返す', () => {
    expect(baseIssueOfPatch('4.1.A')).toBe('4.1');
    expect(baseIssueOfPatch('4.0.2')).toBe('4.0');
    expect(baseIssueOfPatch('6.A')).toBe('6');
    for (const issue of ['4.1', '4.0', '7', 'x']) expect(baseIssueOfPatch(issue)).toBeUndefined();
  });
});

describe('sameBaseIssue', () => {
  it('パッチを外した元の版で比べる', () => {
    for (const [a, b] of [
      ['4.1', '4.1.A'],
      ['4.0', '4.0.2'],
      ['4.0.1', '4.0.2'],
      ['7', '7.0'],
      ['6', '6.A'],
    ])
      expect(sameBaseIssue(a!, b!)).toBe(true);
    for (const [a, b] of [
      ['4.1', '4.2'],
      ['4.0.2', '4.1.A'],
      ['4.2', '7'],
      ['x', '7'],
    ])
      expect(sameBaseIssue(a!, b!)).toBe(false);
  });
});
