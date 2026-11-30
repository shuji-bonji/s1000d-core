import { describe, expect, it } from 'vitest';
import { CsdbIndex } from './csdb-index.js';
import type { CsdbObject } from './csdb-source.js';
import { parseDmcFileName } from './dmc.js';
import { compareIssueInfo, issueRulesFor, reasonForUpdateOnIssue001 } from './issue-rules.js';

describe('compareIssueInfo', () => {
  const i = (issueNumber: string, inWork = '00') => ({ issueNumber, inWork });

  it('発行番号と作業中番号を、数として比べる', () => {
    expect(compareIssueInfo(i('999'), i('1000'))).toBeLessThan(0);
    expect(compareIssueInfo(i('1000'), i('999'))).toBeGreaterThan(0);
    expect(compareIssueInfo(i('005', '01'), i('005', '00'))).toBeGreaterThan(0);
    expect(compareIssueInfo(i('005', '01'), i('006', '00'))).toBeLessThan(0);
    expect(compareIssueInfo(i('005'), i('005'))).toBe(0);
    expect(compareIssueInfo(i('0010'), i('009'))).toBeGreaterThan(0);
  });

  it('版が無いものは、版があるものより前', () => {
    expect(compareIssueInfo(undefined, i('000', '01'))).toBeLessThan(0);
    expect(compareIssueInfo(i('000', '01'), undefined)).toBeGreaterThan(0);
    expect(compareIssueInfo(undefined, undefined)).toBe(0);
  });
});

describe('CsdbIndex の版の順', () => {
  const object = (fileName: string): CsdbObject => {
    const dm = parseDmcFileName(fileName);
    if (!dm.ok) throw new Error(fileName);
    return { kind: 'dm', path: fileName, fileName, dm: dm.value };
  };

  it('999 と 1000 があるとき、1000 を先に返す', () => {
    const names = ['005-00', '999-00', '1000-00', '1000-01', '998-03'].map(
      (v) => `DMC-KENBAIKI-A-10-20-00-00A-520A-D_${v}_JA-JP.XML`,
    );
    const index = new CsdbIndex(names.map(object));
    const found = index.findDataModules(object(names[0]).dm!.dmCode);
    expect(found.map((o) => `${o.dm!.issueInfo!.issueNumber}-${o.dm!.issueInfo!.inWork}`)).toEqual([
      '1000-01',
      '1000-00',
      '999-00',
      '998-03',
      '005-00',
    ]);
  });
});

describe('issueRulesFor', () => {
  it('Issue 4.0〜4.2 は status に変更の印を持たせず、発行番号は 999 まで', () => {
    for (const issue of ['4.0', '4.0.1', '4.0.2', '4.1', '4.1.A', '4.2']) {
      const r = issueRulesFor(issue);
      expect(r.markableIssueTypes).toEqual(['changed', 'rinstate-changed']);
      expect(r.maxIssueNumber).toBe(999);
      expect(r.checked).toBe(true);
    }
  });

  it('Issue 7 は status にも変更の印を持たせ、発行番号は 99999 まで', () => {
    const r = issueRulesFor('7');
    expect(r.markableIssueTypes).toContain('status');
    expect(r.markableIssueTypes).toContain('rinstate-status');
    expect(r.maxIssueNumber).toBe(99999);
    expect(r.checked).toBe(true);
  });

  it('確かめていない版と、版を読めないときは、Issue 7 の条件を返し、checked を false にする', () => {
    for (const issue of ['5.0', '6', undefined]) {
      const r = issueRulesFor(issue);
      expect(r.markableIssueTypes).toContain('status');
      expect(r.checked).toBe(false);
    }
    expect(issueRulesFor('3.0').checked).toBe(false);
  });
});

describe('reasonForUpdateOnIssue001', () => {
  const i = (issueNumber: string, inWork: string) => ({ issueNumber, inWork });

  it('Issue 4.0 系は、発行番号 001 なら作業中の版でも違反', () => {
    for (const issue of ['4.0', '4.0.1', '4.0.2']) {
      for (const inWork of ['00', '01', '07']) {
        const v = reasonForUpdateOnIssue001(issue, i('001', inWork));
        expect(v?.code).toBe('reason-for-update-on-issue-001');
        expect(v?.specIssue).toBe(issue);
        expect(v?.message).toMatch(/^VIOLATION of S1000D Issue 4\.0/);
        expect(v?.message).toContain(`001-${inWork}`);
      }
      expect(reasonForUpdateOnIssue001(issue, i('002', '01'))).toBeUndefined();
      expect(reasonForUpdateOnIssue001(issue, i('000', '01'))).toBeUndefined();
    }
  });

  it('Issue 4.1 は、001-00 だけが違反', () => {
    expect(reasonForUpdateOnIssue001('4.1', i('001', '00'))?.message).toMatch(/Issue 4\.1/);
    expect(reasonForUpdateOnIssue001('4.1', i('001', '01'))).toBeUndefined();
  });

  it('Issue 4.2 以降と、版を読めないときは、違反にしない', () => {
    for (const issue of ['4.2', '5.0', '6', '7', undefined, '3.0']) {
      expect(reasonForUpdateOnIssue001(issue, i('001', '01'))).toBeUndefined();
      expect(reasonForUpdateOnIssue001(issue, i('001', '00'))).toBeUndefined();
    }
  });
});
