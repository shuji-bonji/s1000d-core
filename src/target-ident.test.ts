/**
 * DM・PM・comment 以外の文書（DML・DDN・UPF・IMF・SCORM コンテンツパッケージ）の識別を読み、
 * 照合と検証の結果の `target` に入れることを確かめる（shuji-bonji/s1000d-stack#41）。
 * 文書はすべて自作の最小のもの。経路と属性は、Issue 4.0〜7 の `xml_schema_flat/` の XSD に合わせている。
 */
import { describe, expect, it } from 'vitest';
import { checkAgainstBrexChain, checkAgainstBrexLayers } from './brex/index.js';
import { formatScormContentPackageCode, formatUpdateCode, readNonDmIdent } from './data-module.js';
import { verifyDataModule } from './verify/verify.js';
import { defaultXmlEngine } from './xml/index.js';

const base = 'http://www.s1000d.org/S1000D_7/xml_schema_flat/';
const ISSUE = '<issueInfo issueNumber="003" inWork="01"/>';
const UPDATE_ATTRS =
  'modelIdentCode="S1000DLIGHTING" systemDiffCode="AAA" systemCode="D00" subSystemCode="0" subSubSystemCode="0" assyCode="00" disassyCode="00" disassyCodeVariant="AA" infoCode="00G" infoCodeVariant="A" itemLocationCode="D"';

const doc = (root: string, xsd: string, section: string, address: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<${root} xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="${base}${xsd}.xsd">
  <${section}>${address}</${section}>
</${root}>`;

const dml = (code: string) =>
  doc(
    'dml',
    'dml',
    'identAndStatusSection',
    `<dmlAddress><dmlIdent>${code}${ISSUE}</dmlIdent></dmlAddress><dmlStatus/>`,
  );
const DML = dml(
  '<dmlCode modelIdentCode="S1000DBIKE" senderIdent="B6865" dmlType="s" yearOfDataIssue="2026" seqNumber="00001"/>',
);
const DDN = doc(
  'ddn',
  'ddn',
  'identAndStatusSection',
  '<ddnAddress><ddnIdent><ddnCode modelIdentCode="S1000DBIKE" senderIdent="B6865" receiverIdent="U8025" yearOfDataIssue="2026" seqNumber="00001"/></ddnIdent></ddnAddress><ddnStatus/>',
);
const UPF = doc(
  'dataUpdateFile',
  'update',
  'updateIdentAndStatusSection',
  `<updateAddress><updateIdent><identExtension extensionProducer="X" extensionCode="Y"/><updateCode objectIdentCode="UPF" ${UPDATE_ATTRS}/><language languageIsoCode="en" countryIsoCode="US"/>${ISSUE}</updateIdent></updateAddress><updateStatus/>`,
);
const imf = (code: string) =>
  doc(
    'icnMetadataFile',
    'icnmetadata',
    'imfIdentAndStatusSection',
    `<imfAddress><imfIdent>${code}${ISSUE}</imfIdent></imfAddress><imfStatus/>`,
  );
const IMF = imf('<imfCode imfIdentIcn="C0419-S1000D0360-001-01"/>');
const SCORM = doc(
  'scormContentPackage',
  'scormcontentpackage',
  'identAndStatusSection',
  `<scormContentPackageAddress><scormContentPackageIdent><scormContentPackageCode modelIdentCode="S1000DBIKE" scormContentPackageIssuer="06RT9" scormContentPackageNumber="00001" scormContentPackageVolume="00"/><language languageIsoCode="en" countryIsoCode="US"/>${ISSUE}</scormContentPackageIdent></scormContentPackageAddress><scormContentPackageStatus/>`,
);

const read = (xml: string) => readNonDmIdent(defaultXmlEngine.parse(xml).document);
const issueInfo = { issueNumber: '003', inWork: '01' };

describe('readNonDmIdent: DML・DDN・UPF・IMF・SCORM の識別（#41）', () => {
  it('dml は dmlCode と issueInfo を読む', () => {
    expect(read(DML)).toEqual({
      dmlCode: {
        modelIdentCode: 'S1000DBIKE',
        senderIdent: 'B6865',
        dmlType: 's',
        yearOfDataIssue: '2026',
        seqNumber: '00001',
      },
      issueInfo,
    });
  });

  it('ddn は ddnCode を読む。ddnIdent に issueInfo は無い', () => {
    expect(read(DDN)).toEqual({
      ddnCode: {
        modelIdentCode: 'S1000DBIKE',
        senderIdent: 'B6865',
        receiverIdent: 'U8025',
        yearOfDataIssue: '2026',
        seqNumber: '00001',
      },
    });
  });

  it('dataUpdateFile は updateCode（objectIdentCode と dmCode と同じ 11 個の属性）と issueInfo を読む', () => {
    const r = read(UPF);
    expect(r.updateCode).toMatchObject({
      objectIdentCode: 'UPF',
      modelIdentCode: 'S1000DLIGHTING',
      infoCode: '00G',
      itemLocationCode: 'D',
    });
    expect(Object.keys(r.updateCode!)).toHaveLength(12);
    expect(r.issueInfo).toEqual(issueInfo);
    expect(formatUpdateCode(r.updateCode!)).toBe('UPF-S1000DLIGHTING-AAA-D00-00-00-00AA-00GA-D');
  });

  it('icnMetadataFile は imfCode を imfIdentIcn の文字列のまま読む', () => {
    expect(read(IMF)).toEqual({ imfCode: 'C0419-S1000D0360-001-01', issueInfo });
    // ICN として分解できない文字列でも、書かれた値のまま返す（XSD の型は xs:string）
    expect(read(imf('<imfCode imfIdentIcn="not an ICN"/>')).imfCode).toBe('not an ICN');
  });

  it('scormContentPackage は scormContentPackageCode と issueInfo を読む', () => {
    const r = read(SCORM);
    expect(r.scormContentPackageCode).toEqual({
      modelIdentCode: 'S1000DBIKE',
      scormContentPackageIssuer: '06RT9',
      scormContentPackageNumber: '00001',
      scormContentPackageVolume: '00',
    });
    expect(r.issueInfo).toEqual(issueInfo);
    expect(formatScormContentPackageCode(r.scormContentPackageCode!)).toBe(
      'S1000DBIKE-06RT9-00001-00',
    );
  });

  it('コードの要素が無い、または属性が欠けているときは、コードを付けない', () => {
    // 属性が 1 つ欠けている
    const lacking = read(
      dml(
        '<dmlCode modelIdentCode="S1000DBIKE" senderIdent="B6865" dmlType="s" seqNumber="00001"/>',
      ),
    );
    expect(lacking.dmlCode).toBeUndefined();
    expect(lacking.issueInfo).toEqual(issueInfo);
    // コードの要素が無い
    expect(read(imf(''))).toEqual({ issueInfo });
    expect(read(imf('<imfCode/>'))).toEqual({ issueInfo });
    // 識別の要素そのものが無い
    expect(read(doc('ddn', 'ddn', 'identAndStatusSection', '<ddnStatus/>'))).toEqual({});
  });
});

describe('target に識別が入る（#41）', () => {
  it('checkAgainstBrexChain と checkAgainstBrexLayers の target', async () => {
    const chain = await checkAgainstBrexChain(IMF, () => undefined);
    expect(chain.target).toMatchObject({
      imfCode: 'C0419-S1000D0360-001-01',
      issueInfo,
      schemaName: 'icnmetadata',
    });
    expect(chain.target.dmCode).toBeUndefined();
    const layers = checkAgainstBrexLayers(DML, []);
    expect(layers.target.dmlCode?.seqNumber).toBe('00001');
    expect(layers.target.issueInfo).toEqual(issueInfo);
    // ddn には issueInfo が無いので、target にも付かない
    const ddn = await checkAgainstBrexChain(DDN, () => undefined);
    expect(ddn.target.ddnCode?.receiverIdent).toBe('U8025');
    expect('issueInfo' in ddn.target).toBe(false);
  });

  it('verifyDataModule の status.target', async () => {
    const opts = { now: () => new Date(2026, 11, 3) };
    const upf = await verifyDataModule(UPF, opts);
    expect(upf.status.target.updateCode?.objectIdentCode).toBe('UPF');
    expect(upf.status.target.issueInfo).toEqual(issueInfo);
    const scorm = await verifyDataModule(SCORM, opts);
    expect(scorm.status.target.scormContentPackageCode?.scormContentPackageIssuer).toBe('06RT9');
    expect(scorm.status.target.dmCode).toBeUndefined();
  });
});
