import { describe, expect, it } from 'vitest';
import { releaseIssue } from './release.js';
import { startRevision } from './start.js';

interface Sample {
  issue?: string;
  inWork?: string;
  /** '' を渡すと、issueType の属性を書かない */
  issueType?: string;
  spec?: string;
  qa?: string;
  reason?: boolean;
  marks?: boolean;
}

/** 作業中の版の手順 DM（自作。属性を複数の行に分けた開始タグを含む） */
const inWork = (o: Sample = {}) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<!-- 自作の見本 -->
<dmodule xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:noNamespaceSchemaLocation="http://www.s1000d.org/S1000D_${o.spec ?? '7'}/xml_schema_flat/proced.xsd">
  <identAndStatusSection>
    <dmAddress>
      <dmIdent>
        <dmCode modelIdentCode="KENBAIKI" systemDiffCode="A" systemCode="10" subSystemCode="2"
                subSubSystemCode="0" assyCode="00" disassyCode="00" disassyCodeVariant="A"
                infoCode="520" infoCodeVariant="A" itemLocationCode="D"/>
        <language languageIsoCode="ja" countryIsoCode="JP"/>
        <issueInfo issueNumber="${o.issue ?? '005'}"
                   inWork='${o.inWork ?? '01'}'/>
      </dmIdent>
      <dmAddressItems>
        <issueDate year="2026" month="10" day="01"/>
        <dmTitle><techName>券売機</techName><infoName>取り外し</infoName></dmTitle>
      </dmAddressItems>
    </dmAddress>
    <dmStatus${o.issueType === '' ? '' : ` issueType="${o.issueType ?? 'changed'}"`}>
      <security securityClassification="01"/>
      ${o.qa ?? '<qualityAssurance>\n        <firstVerification verificationType="tabtop"/>\n      </qualityAssurance>'}
${
  o.reason === false
    ? ''
    : `      <reasonForUpdate id="rfu-0001" updateReasonType="urt02">
        <simplePara>手順 2 を足した。</simplePara>
      </reasonForUpdate>
`
}      <remarks><simplePara>備考</simplePara></remarks>
    </dmStatus>
  </identAndStatusSection>
  <content>
    <procedure>
      <mainProcedure>
        <proceduralStep id="stp-0001">
          <para>カバーを開ける。</para>
        </proceduralStep>
        <proceduralStep id="stp-0002"${
          o.marks === false
            ? ''
            : `
                        changeType="add"
                        changeMark="1"
                        reasonForUpdateRefIds="rfu-0001"`
        }>
          <para>ねじを外す。</para>
        </proceduralStep>
      </mainProcedure>
    </procedure>
  </content>
</dmodule>
`;

const reasons = (r: { refusals: { reason: string }[] }) => r.refusals.map((x) => x.reason);

describe('releaseIssue', () => {
  it('作業中の版を発行済みの版にし、書き換えた範囲のほかは元の文字列のまま', () => {
    const xml = inWork();
    const r = releaseIssue(xml, { issueDate: '2026-11-29', qualityAssurance: 'unverified' });
    expect(r.refusals).toEqual([]);
    expect(r.released).toBe(true);
    expect(r.previous).toEqual({
      issueInfo: { issueNumber: '005', inWork: '01' },
      issueType: 'changed',
    });
    expect(r.issueInfo).toEqual({ issueNumber: '006', inWork: '00' });
    expect(r.issueType).toBe('changed');
    expect(r.issueDate).toBe('2026-11-29');
    expect(r.specIssue).toBe('7');
    expect(r.qualityAssurance).toEqual([{ unverified: true }]);
    expect(r.fileName).toBe('DMC-KENBAIKI-A-10-20-00-00A-520A-D_006-00_JA-JP.XML');
    const expected = xml
      .replace('issueNumber="005"', 'issueNumber="006"')
      .replace("inWork='01'", "inWork='00'")
      .replace('month="10" day="01"', 'month="11" day="29"')
      .replace(
        '<qualityAssurance>\n        <firstVerification verificationType="tabtop"/>\n      </qualityAssurance>',
        '<qualityAssurance><unverified/></qualityAssurance>',
      );
    expect(r.xml).toBe(expected);
    // 変更の印と更新の理由は残る
    expect(r.xml).toContain('changeType="add"');
    expect(r.xml).toContain('<reasonForUpdate id="rfu-0001"');
    expect(r.notes.join('\n')).toMatch(/unverified/);
  });

  it('"keep" は qualityAssurance の文字列を変えず、書かれている形を知らせる', () => {
    const xml = inWork();
    const r = releaseIssue(xml, { issueDate: '2026-11-29', qualityAssurance: 'keep' });
    expect(r.released).toBe(true);
    expect(r.xml).toContain(
      '<qualityAssurance>\n        <firstVerification verificationType="tabtop"/>\n      </qualityAssurance>',
    );
    expect(r.qualityAssurance).toEqual([{ unverified: false, first: 'tabtop' }]);
    expect(r.notes.join('\n')).toMatch(/kept as written \(firstVerification tabtop\)/);
  });

  it('検証の方法を渡すと、その形に書き換える。同じ形なら文字列を変えない', () => {
    const xml = inWork({ qa: '<qualityAssurance><unverified/></qualityAssurance>' });
    const r = releaseIssue(xml, {
      issueDate: '2026-11-29',
      qualityAssurance: { first: 'onobject', second: 'ttandoo' },
    });
    expect(r.xml).toContain(
      '<qualityAssurance><firstVerification verificationType="onobject"/><secondVerification verificationType="ttandoo"/></qualityAssurance>',
    );
    expect(r.qualityAssurance).toEqual([
      { unverified: false, first: 'onobject', second: 'ttandoo' },
    ]);

    const same = inWork();
    const s = releaseIssue(same, {
      issueDate: '2026-11-29',
      qualityAssurance: { first: 'tabtop' },
    });
    expect(s.xml).toContain(
      '<qualityAssurance>\n        <firstVerification verificationType="tabtop"/>\n      </qualityAssurance>',
    );
  });

  it('空要素タグの qualityAssurance も書き換える', () => {
    const xml = inWork({ qa: '<qualityAssurance applicRefId="app-0001" />' });
    const r = releaseIssue(xml, { issueDate: '2026-11-29', qualityAssurance: 'unverified' });
    expect(r.released).toBe(true);
    expect(r.xml).toContain(
      '<qualityAssurance applicRefId="app-0001"><unverified/></qualityAssurance>',
    );
  });

  it('000-NN は 001-00 になり、issueType は new のまま', () => {
    const xml = inWork({
      issue: '000',
      inWork: '03',
      issueType: 'new',
      reason: false,
      marks: false,
    });
    const r = releaseIssue(xml, { issueDate: '2026-11-29', qualityAssurance: 'keep' });
    expect(r.refusals).toEqual([]);
    expect(r.issueInfo).toEqual({ issueNumber: '001', inWork: '00' });
    expect(r.issueType).toBe('new');
    expect(r.fileName).toBe('DMC-KENBAIKI-A-10-20-00-00A-520A-D_001-00_JA-JP.XML');
  });

  it('000-NN で issueType が new でなければ断る', () => {
    const xml = inWork({ issue: '000', issueType: 'changed' });
    const r = releaseIssue(xml, { issueDate: '2026-11-29', qualityAssurance: 'keep' });
    expect(r.released).toBe(false);
    expect(reasons(r)).toEqual(['issue-type-input-error']);
    expect(r.xml).toBe(xml);
  });

  it('new のまま始めた 001-NN は、issueType の入力が要る', () => {
    const xml = inWork({ issue: '001', issueType: 'new', marks: false });
    const none = releaseIssue(xml, { issueDate: '2026-11-29', qualityAssurance: 'keep' });
    expect(reasons(none)).toEqual(['issue-type-input-error']);
    const bad = releaseIssue(xml, {
      issueDate: '2026-11-29',
      qualityAssurance: 'keep',
      issueType: 'new' as never,
    });
    expect(reasons(bad)).toEqual(['issue-type-input-error']);
    const ok = releaseIssue(xml, {
      issueDate: '2026-11-29',
      qualityAssurance: 'keep',
      issueType: 'revised',
    });
    expect(ok.refusals).toEqual([]);
    expect(ok.issueInfo).toEqual({ issueNumber: '002', inWork: '00' });
    expect(ok.issueType).toBe('revised');
    expect(ok.xml).toContain('<dmStatus issueType="revised">');
  });

  it('issueType が要らないときに渡すと断る', () => {
    const r = releaseIssue(inWork(), {
      issueDate: '2026-11-29',
      qualityAssurance: 'keep',
      issueType: 'revised',
    });
    expect(reasons(r)).toEqual(['issue-type-input-error']);
  });

  it('発行済みの版、削除・復帰の版は断る', () => {
    const released = releaseIssue(inWork({ inWork: '00' }), {
      issueDate: '2026-11-29',
      qualityAssurance: 'keep',
    });
    expect(reasons(released)).toEqual(['not-in-work']);
    for (const issueType of [
      'deleted',
      'rinstate-changed',
      'rinstate-revised',
      'rinstate-status',
    ]) {
      const r = releaseIssue(inWork({ issueType }), {
        issueDate: '2026-11-29',
        qualityAssurance: 'keep',
      });
      expect(reasons(r)).toContain('unsupported-issue-type');
    }
  });

  it('発行日が無い・実在しない日付なら断る', () => {
    for (const issueDate of [undefined, '', '2026-02-30', '2026/11/29', '20261129', 20261129]) {
      const r = releaseIssue(inWork(), { issueDate: issueDate as never, qualityAssurance: 'keep' });
      expect(reasons(r)).toEqual(['issue-date-input-error']);
    }
  });

  it('qualityAssurance の入力が無い・形が違えば断る', () => {
    for (const qualityAssurance of [
      undefined,
      'verified',
      {},
      { first: 'desk' },
      { first: 'tabtop', second: 'x' },
      { first: 'tabtop', third: 'tabtop' },
      { second: 'tabtop' },
    ]) {
      const r = releaseIssue(inWork(), {
        issueDate: '2026-11-29',
        qualityAssurance: qualityAssurance as never,
      });
      expect(reasons(r)).toEqual(['quality-assurance-input-error']);
    }
  });

  it('qualityAssurance が無い・2 つ以上あるとき、書き換える指定は断り、keep は通す', () => {
    const two = inWork({
      qa: '<qualityAssurance applicRefId="a"><unverified/></qualityAssurance>\n      <qualityAssurance applicRefId="b"><firstVerification verificationType="tabtop"/></qualityAssurance>',
    });
    expect(
      reasons(releaseIssue(two, { issueDate: '2026-11-29', qualityAssurance: 'unverified' })),
    ).toEqual(['multiple-quality-assurance']);
    const kept = releaseIssue(two, { issueDate: '2026-11-29', qualityAssurance: 'keep' });
    expect(kept.released).toBe(true);
    expect(kept.qualityAssurance).toEqual([
      { unverified: true },
      { unverified: false, first: 'tabtop' },
    ]);
    const none = inWork({ qa: '' });
    expect(
      reasons(releaseIssue(none, { issueDate: '2026-11-29', qualityAssurance: 'unverified' })),
    ).toEqual(['no-quality-assurance']);
    expect(releaseIssue(none, { issueDate: '2026-11-29', qualityAssurance: 'keep' }).released).toBe(
      true,
    );
  });

  it('変更の印があり、issueType が印を持てない値・属性なしなら断る', () => {
    for (const issueType of ['revised', '']) {
      const r = releaseIssue(inWork({ issueType }), {
        issueDate: '2026-11-29',
        qualityAssurance: 'keep',
      });
      expect(reasons(r)).toEqual(['change-marks-need-issue-type']);
    }
  });

  it('変更の印を持つ status の版は、Issue 7 では通り、Issue 4.0〜4.2 では断る', () => {
    const opts = { issueDate: '2026-11-29', qualityAssurance: 'keep' } as const;
    expect(releaseIssue(inWork({ issueType: 'status' }), opts).released).toBe(true);
    for (const spec of ['4-0', '4-1', '4-2']) {
      const r = releaseIssue(inWork({ issueType: 'status', spec }), opts);
      expect(reasons(r)).toEqual(['change-marks-need-issue-type']);
      expect(r.specIssue).toBe(spec.replace('-', '.'));
      expect(releaseIssue(inWork({ spec }), opts).released).toBe(true);
    }
  });

  it('002 以降で、changed 以外の版に reasonForUpdate が無ければ断る（001-NN からの発行を含む）', () => {
    const opts = { issueDate: '2026-11-29', qualityAssurance: 'keep' } as const;
    const base = { issue: '001', reason: false, marks: false } as const;
    for (const issueType of ['revised', 'status']) {
      expect(reasons(releaseIssue(inWork({ ...base, issueType }), opts))).toEqual([
        'reason-for-update-missing',
      ]);
      expect(releaseIssue(inWork({ ...base, issueType, reason: true }), opts).released).toBe(true);
    }
    // changed と、issueType の属性が無い版は、この条件に当たらない
    const changed = releaseIssue(inWork({ ...base, issueType: 'changed' }), opts);
    expect(changed.released).toBe(true);
    expect(changed.notes.join('\n')).toMatch(/no change markup/);
    const noType = releaseIssue(inWork({ ...base, issueType: '' }), opts);
    expect(noType.released).toBe(true);
    expect(noType.issueType).toBeUndefined();
    expect(noType.notes.join('\n')).toMatch(/no issueType attribute/);
  });

  it('発行番号の桁: Issue 7 は 999 の次を 1000 と書き、Issue 4.x は断る', () => {
    const opts = { issueDate: '2026-11-29', qualityAssurance: 'keep' } as const;
    const r7 = releaseIssue(inWork({ issue: '999' }), opts);
    expect(r7.issueInfo).toEqual({ issueNumber: '1000', inWork: '00' });
    expect(r7.fileName).toBe('DMC-KENBAIKI-A-10-20-00-00A-520A-D_1000-00_JA-JP.XML');
    expect(reasons(releaseIssue(inWork({ issue: '99999' }), opts))).toEqual([
      'issue-number-overflow',
    ]);
    expect(reasons(releaseIssue(inWork({ issue: '999', spec: '4-2' }), opts))).toEqual([
      'issue-number-overflow',
    ]);
  });

  it('reasonForUpdate を持つ 000-NN を 001-00 として発行すると、Issue 4.0・4.1 では違反であることを知らせる', () => {
    const opts = { issueDate: '2026-11-29', qualityAssurance: 'keep' } as const;
    const base = { issue: '000', issueType: 'new', marks: false } as const;
    for (const spec of ['4-0', '4-1']) {
      const r = releaseIssue(inWork({ ...base, spec }), opts);
      expect(r.released).toBe(true);
      expect(r.issueInfo).toEqual({ issueNumber: '001', inWork: '00' });
      expect(r.knownViolations?.map((v) => v.code)).toEqual(['reason-for-update-on-issue-001']);
      expect(r.notes.some((n) => n.startsWith('VIOLATION'))).toBe(true);
    }
    for (const spec of ['4-2', '7']) {
      expect(releaseIssue(inWork({ ...base, spec }), opts).knownViolations).toBeUndefined();
    }
    // 理由が無ければ、どの版でも違反にしない
    expect(
      releaseIssue(inWork({ ...base, spec: '4-0', reason: false }), opts).knownViolations,
    ).toBeUndefined();
  });

  it('確かめていない版（Issue 5.0・6）では、使った条件を notes で知らせる', () => {
    const opts = { issueDate: '2026-11-29', qualityAssurance: 'keep' } as const;
    const r = releaseIssue(inWork({ spec: '6' }), opts);
    expect(r.released).toBe(true);
    expect(r.notes.join('\n')).toMatch(/For Issue 6, the conditions of Issue 7 were used/);
    expect(releaseIssue(inWork(), opts).notes.join('\n')).not.toMatch(/were used/);
  });

  it('PM でも動き、fileName は返さない', () => {
    const pm = `<?xml version="1.0" encoding="UTF-8"?>
<pm xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.s1000d.org/S1000D_7/xml_schema_flat/pm.xsd">
  <identAndStatusSection>
    <pmAddress>
      <pmIdent>
        <pmCode modelIdentCode="KENBAIKI" pmIssuer="K0001" pmNumber="00001" pmVolume="00"/>
        <language languageIsoCode="ja" countryIsoCode="JP"/>
        <issueInfo issueNumber="002" inWork="01"/>
      </pmIdent>
      <pmAddressItems>
        <issueDate year="2026" month="10" day="01"/>
        <pmTitle>券売機</pmTitle>
      </pmAddressItems>
    </pmAddress>
    <pmStatus issueType="revised">
      <security securityClassification="01"/>
      <qualityAssurance><unverified/></qualityAssurance>
    </pmStatus>
  </identAndStatusSection>
  <content><pmEntry><pmEntryTitle>章</pmEntryTitle></pmEntry></content>
</pm>
`;
    const r = releaseIssue(pm, { issueDate: '2026-11-29', qualityAssurance: 'keep' });
    expect(r.refusals).toEqual([]);
    expect(r.issueInfo).toEqual({ issueNumber: '003', inWork: '00' });
    expect(r.fileName).toBeUndefined();
    expect(r.xml).toContain('<issueInfo issueNumber="003" inWork="00"/>');
    expect(r.xml).toContain('<issueDate year="2026" month="11" day="29"/>');
  });

  it('整形式でない XML は断る', () => {
    const r = releaseIssue('<dmodule>', { issueDate: '2026-11-29', qualityAssurance: 'keep' });
    expect(r.released).toBe(false);
    expect(reasons(r)).toEqual(['xml-not-well-formed']);
  });

  it('startRevision → releaseIssue で、005-00 が 005-01、006-00 になる', () => {
    const released = inWork({ inWork: '00' });
    const started = startRevision(released, { issueType: 'revised' });
    expect(started.issueInfo).toEqual({ issueNumber: '005', inWork: '01' });
    // revised で始めた版は reasonForUpdate が無いので、そのままでは発行できない
    const opts = { issueDate: '2026-11-29', qualityAssurance: 'unverified' } as const;
    expect(reasons(releaseIssue(started.xml, opts))).toEqual(['reason-for-update-missing']);
  });
});

describe('startRevision の qualityAssurance', () => {
  const released = () => inWork({ inWork: '00' });

  it('省略すると変えず、検証済みのままであることを notes で知らせる', () => {
    const r = startRevision(released(), { issueType: 'changed' });
    expect(r.started).toBe(true);
    expect(r.xml).toContain('<firstVerification verificationType="tabtop"/>');
    expect(r.qualityAssurance).toEqual([{ unverified: false, first: 'tabtop' }]);
    expect(r.notes.join('\n')).toMatch(/Chap 3\.7, Para 2\.3/);
  });

  it('"unverified" を渡すと、unverified に戻す', () => {
    const r = startRevision(released(), { issueType: 'changed', qualityAssurance: 'unverified' });
    expect(r.started).toBe(true);
    expect(r.xml).toContain('<qualityAssurance><unverified/></qualityAssurance>');
    expect(r.xml).not.toContain('firstVerification');
    expect(r.qualityAssurance).toEqual([{ unverified: true }]);
    expect(r.notes.join('\n')).toMatch(/set back to unverified/);
  });

  it('"unverified" 以外の値、qualityAssurance が無い・2 つ以上ある文書は断る', () => {
    for (const qualityAssurance of ['keep', { first: 'tabtop' }, 'verified']) {
      const r = startRevision(released(), {
        issueType: 'changed',
        qualityAssurance: qualityAssurance as never,
      });
      expect(reasons(r)).toEqual(['quality-assurance-input-error']);
    }
    const none = inWork({ inWork: '00', qa: '' });
    expect(
      reasons(startRevision(none, { issueType: 'changed', qualityAssurance: 'unverified' })),
    ).toEqual(['no-quality-assurance']);
    const two = inWork({
      inWork: '00',
      qa: '<qualityAssurance applicRefId="a"><unverified/></qualityAssurance><qualityAssurance applicRefId="b"><unverified/></qualityAssurance>',
    });
    expect(
      reasons(startRevision(two, { issueType: 'changed', qualityAssurance: 'unverified' })),
    ).toEqual(['multiple-quality-assurance']);
  });
});
