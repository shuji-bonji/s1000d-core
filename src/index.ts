/**
 * @shuji-bonji/s1000d-core
 *
 * S1000D® の CSDB オブジェクトを読むための共通ライブラリ。
 * s1000d-brex-mcp / reader / verify / writer が共有する。
 *
 * S1000D® は ASD の登録商標です。このライブラリは ASD とは無関係で、仕様書・スキーマ・公式サンプルを含みません。
 */
export * from './types.js';
export { CORE_INFO } from './info.js';
export {
  BREX_INFO_CODE,
  formatDmc,
  formatDmcFileName,
  isBrexDmc,
  parseDmc,
  parseDmcFileName,
  sameDmc,
} from './dmc.js';
export { formatIcn, parseIcn, parseIcnFileName } from './icn.js';
export {
  DEFAULT_BUILD_ISSUE,
  buildSchemaLocation,
  baseIssueOfPatch,
  compareIssues,
  isIssueString,
  parseSchemaLocation,
  sameBaseIssue,
  type SchemaLocationInfo,
} from './schema-location.js';
export {
  formatScormContentPackageCode,
  formatUpdateCode,
  readBrexDmRefOf,
  readCommentCodeElement,
  readDataModuleInfo,
  readDmCodeElement,
  readDmRef,
  readIdentAndStatus,
  readNonDmIdent,
  readPmCodeElement,
  readTargetIdent,
  type NonDmIdent,
} from './data-module.js';
export * from './locations.js';
export * from './input-listing.js';
export * from './http-auth.js';
export * from './xml/index.js';
export * from './xml/schema-validator.js';
export * from './verify/index.js';
export * from './brex/index.js';
export {
  createBrexResolver,
  createDirectoryBrexResolver,
  findDataModule,
  listDataModules,
  type CsdbEntry,
} from './csdb.js';
export { formatPmc, parsePmc, parsePmcFileName, samePmc } from './pmc.js';
export { CsdbIndex } from './csdb-index.js';
export {
  CSDB_WALK_LIMITS,
  CsdbWriteConflictError,
  DirectoryCsdbSource,
  MemoryCsdbSource,
  classifyCsdbFileName,
  csdbWalkTruncationNote,
  fingerprintDirs,
  isWritableCsdbSource,
  listCsdbObjects,
  walkCsdbDirs,
  type CsdbObject,
  type CsdbObjectKind,
  type CsdbSource,
  type CsdbWalkTruncation,
  type CsdbWriteOptions,
  type MemoryCsdbEntry,
  type WritableCsdbSource,
} from './csdb-source.js';
export * from './refs/index.js';
export * from './applic/index.js';
export * from './content/index.js';
export * from './fix/index.js';
export * from './segments/index.js';
export * from './edit/index.js';
export * from './revision/index.js';
export * from './write/index.js';
export * from './dml/index.js';
export * from './comment/index.js';
export {
  CONFIG_PATH_ENV,
  CSDB_DIR_ENV,
  DEFAULT_ISSUE_ENV,
  INPUT_DIRS_ENV,
  LEGACY_ALLOWED_DIRS_ENV,
  REPORT_DIR_ENV,
  SCHEMA_DIR_ENV,
  SPEC_DIR_ENV,
  resolveBuildIssue,
  resolveStackConfig,
  specDirHowTo,
  stackConfigPath,
  type BuildIssueSource,
  type ResolveStackConfigOptions,
  type ResolvedBuildIssue,
  type ResolvedStackConfig,
  type StackConfigFile,
  type StackConfigSource,
} from './stack-config.js';
export { compareIssueInfo, issueRulesFor, reasonForUpdateOnIssue001 } from './issue-rules.js';
export type { IssueRules, KnownViolation } from './issue-rules.js';
