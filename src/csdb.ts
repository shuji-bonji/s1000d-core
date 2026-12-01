/**
 * フォルダーを CSDB として扱い、DMC からファイルを探す。
 *
 * S1000D は CSDB の機能を定めるが、特定の保管方法は定めない。ここでは「フォルダーの中に
 * `DMC-….XML` の名前で置かれたファイル」を CSDB と見なす（配布物の Bike Samples と同じ形）。
 */
import { readdirSync, statSync } from 'node:fs';
import { compareIssueInfo } from './issue-rules.js';
import { join } from 'node:path';
import { readBrex } from './brex/read.js';
import type { BrexDocument } from './brex/types.js';
import type { BrexResolver } from './brex/chain.js';
import { CsdbIndex } from './csdb-index.js';
import { parseDmcFileName, sameDmc } from './dmc.js';
import type { DmCode, DmRef, DmcFileName } from './types.js';
import type { XmlEngine } from './xml/engine.js';
import { defaultXmlEngine } from './xml/xmldom-fontoxpath.js';

export interface CsdbEntry {
  path: string;
  name: DmcFileName;
}

/** フォルダー（再帰）から DMC ファイルを集める。 */
export function listDataModules(dirs: string[]): CsdbEntry[] {
  const out: CsdbEntry[] = [];
  const walk = (dir: string) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
        walk(p);
      } else if (/^DMC-.*\.xml$/i.test(e.name)) {
        const name = parseDmcFileName(e.name);
        if (name.ok) out.push({ path: p, name: name.value });
      }
    }
  };
  for (const d of dirs) {
    try {
      if (statSync(d).isDirectory()) walk(d);
    } catch {
      // 無いフォルダーは無視する
    }
  }
  return out;
}

/**
 * DMC（発行情報は見ない）に一致するファイルを、優先順に並べて返す。
 * 発行情報付きの名前（CSDB の形）を先に、同じなら発行番号が大きいものを先にする。
 */
export function findDataModules(entries: CsdbEntry[], dmCode: DmCode): CsdbEntry[] {
  return entries
    .filter((e) => sameDmc(e.name.dmCode, dmCode))
    .sort((a, b) => compareIssueInfo(b.name.issueInfo, a.name.issueInfo));
}

/** DMC に一致するファイルのうち、最も優先されるものを返す。 */
export function findDataModule(entries: CsdbEntry[], dmCode: DmCode): CsdbEntry | undefined {
  return findDataModules(entries, dmCode)[0];
}

/**
 * CSDB の索引から BREX を探す BrexResolver を作る。中身は索引の `CsdbSource` から読む。
 * 既定 BREX（`S1000D_SPEC_DIR` の中）とプロジェクトの CSDB を同じ索引に入れておけば、連鎖を最後までたどれる。
 *
 * 参照に発行番号（`ref.issueInfo`）があれば、その版の BREX を返す。その版が無いとき、または参照に発行番号が
 * 無いときは、発行番号のいちばん大きいものを返す（shuji-bonji/s1000d-stack#37。本文の `dmRef` の解決と同じ）。
 * 発行番号は数として比べる（`004` と `4` は同じ）。
 */
export function createBrexResolver(
  index: CsdbIndex,
  engine: XmlEngine = defaultXmlEngine,
): BrexResolver {
  const cache = new Map<string, BrexDocument | undefined>();
  const resolver: BrexResolver = (ref: DmRef) => {
    // 同じ DMC でも、指す版が違えば返す BREX が違うので、版も鍵に入れる
    const wanted = ref.issueInfo;
    const key = JSON.stringify([ref.dmCode, wanted ? [wanted.issueNumber, wanted.inWork] : null]);
    if (cache.has(key)) return cache.get(key);
    // 発行番号の大きい順。参照が版を指していれば、その版のものを前に寄せる
    const all = index.findDataModules(ref.dmCode);
    const isWanted = (o: (typeof all)[number]) =>
      wanted !== undefined && o.dm?.issueInfo !== undefined
        ? compareIssueInfo(o.dm.issueInfo, wanted) === 0
        : false;
    const candidates = wanted ? [...all.filter(isWanted), ...all.filter((o) => !isWanted(o))] : all;
    // ファイル名が一致しても中身の DMC が違うことがある（配布物のデータ辞書の見本など）。
    // 中身の DMC が参照と一致するものを優先し、無ければ最初に読めたものを返す
    let fallback: BrexDocument | undefined;
    let brex: BrexDocument | undefined;
    for (const obj of candidates) {
      let r;
      try {
        r = readBrex(index.read(obj), engine);
      } catch {
        continue;
      }
      if (!r.ok) continue;
      if (sameDmc(r.value.dmCode, ref.dmCode)) {
        brex = r.value;
        break;
      }
      fallback ??= r.value;
    }
    brex ??= fallback;
    cache.set(key, brex);
    return brex;
  };
  resolver.availableIssues = (dmCode) =>
    index
      .findDataModules(dmCode)
      .map((o) => o.dm?.issueInfo)
      .filter((i): i is NonNullable<typeof i> => i !== undefined);
  return resolver;
}

/**
 * フォルダー群から BREX を探す BrexResolver を作る（`createBrexResolver(CsdbIndex.fromDirs(dirs))` と同じ）。
 */
export function createDirectoryBrexResolver(
  dirs: string[],
  engine: XmlEngine = defaultXmlEngine,
): BrexResolver {
  return createBrexResolver(CsdbIndex.fromDirs(dirs), engine);
}
