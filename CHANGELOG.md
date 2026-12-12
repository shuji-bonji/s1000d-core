# Changelog

## 0.33.0 (2026-12-12)

- 入力の置き場所（`S1000D_INPUT_DIRS`・`inputDirs`）のファイルを一覧する `listInputFiles` と、その上限 `INPUT_LIST_LIMITS` を足しました（`src/input-listing.ts`）。
  - 返すのは、置き場所からの相対パス（区切りは `/`）と、他のツールの引数にそのまま渡せる値 `argument` です。同じ相対パスが他の置き場所や CSDB にもあるときだけ、`argument` を絶対パスにします（`ambiguous-path` を避けるため）。
  - 読むだけです。置き場所の外は見ません。シンボリックリンクはファイルもフォルダーもたどらず、数（`skippedLinks`）だけ返します。ドットで始まる名前と `node_modules` は見ません。
  - `under`（置き場所の中のサブフォルダー）・`extensions`・`match` で絞れます。`under` に絶対パス・`~`・置き場所の外へ出るパスを渡すと、`outside-locations` で断ります。リンクを通って外へ出る `under` は開きません。
  - 上限: 深さ（既定 5、最大 20）・1 回に返す件数（既定 200、最大 1000）・見る項目の数（100,000）。上限に当たったことは `dirsBeyondMaxDepth`・`entryLimitReached` で返します。
- `LocationError` の種類に `input-dirs-not-set`（CSDB はあるが、入力の置き場所が無い）を足しました。
- `LOCATIONS_INSTRUCTIONS` の最後の文を、「入力の置き場所を一覧するツールは無い」から、「s1000d-reader-mcp の `list_inputs` があれば使い、パスを推測しない」に変えました。4 サーバーの instructions に入ります。

## 0.32.0 (2026-12-12)

MCP サーバーが読み書きする場所を、目的ごとの起動時の設定に分けました。設定していないときに「どこでも読み書きできる」状態になっていたのをやめ、場所の引数を伴う呼び出しを断ります。**破壊的な変更です**（`allowed-dirs.ts` の API を取り除きました）。

### 場所の設定（`stack-config.ts`）

| 場所 | 環境変数 | 設定ファイル | 使い道 |
|---|---|---|---|
| CSDB | `S1000D_CSDB_DIR` | `csdbDirs` | 読み書き。1 件目が書き込み先 |
| 入力の置き場所（新規） | `S1000D_INPUT_DIRS` | `inputDirs` | 読むだけ |
| レポートの出力先（新規） | `S1000D_REPORT_DIR` | `reportDir` | verify のレポート |

- `resolveStackConfig` が `inputDirs`・`inputDirsSource`・`reportDir`・`reportDirSource` を返します。`S1000D_ALLOWED_DIRS`・`allowedDirs` は読まず、残っていれば `legacyAllowedDirs` で知らせます。
- 定数 `INPUT_DIRS_ENV`・`REPORT_DIR_ENV`・`LEGACY_ALLOWED_DIRS_ENV` を足し、`ALLOWED_DIRS_ENV` を取り除きました。

### 場所の検査（`locations.ts`。`allowed-dirs.ts` の代わり）

- `resolveLocations`・`locationsFromConfig`・`hasLocations` で、設定した場所を実際のパス（シンボリックリンクを解いたもの）で持ちます。
- `resolveReadPath(path, argument)`: 読むパスを解きます。絶対パスは、入力の置き場所か CSDB の中に限ります。相対パスは、入力の置き場所、次に CSDB を基準に解き、1 か所で見つかればそれを、2 か所以上なら `ambiguous-path`（`candidates`）、どこにも無ければ `file-not-found`（`searched`）、基準の外へ出るなら `outside-locations` を返します。`~` は展開しません。どちらも未設定なら `locations-not-set`。
- `isInCsdb`・`assertWritablePath`（入力の置き場所は `read-only-location`）。
- `resolveReportFile(reportFile, argument)`: レポートの出力先の中のファイル名を解きます。相対パスで、各部分は `[A-Za-z0-9._-]+`、`.json` で終わるものに限ります（`invalid-report-file`）。出力先が未設定なら `report-dir-not-set`。
- 誤りは `LocationError`（`code`・`argument`・`detail`・`extra`）。`code` は `locations-not-set`・`outside-locations`・`ambiguous-path`・`file-not-found`・`read-only-location`・`report-dir-not-set`・`invalid-report-file`・`argument-removed`。
- `rejectRemovedArguments` と文 `CSDB_DIRS_ARGUMENT_REMOVED`・`REPORT_PATH_ARGUMENT_REMOVED`: 廃止した引数を黙って無視せずに断るためのものです。
- `locationsStartupLines`（起動時の告知。未設定なら目立つ枠で書く）・`locationsInstructionsPrefix`（未設定なら instructions の先頭に `IMPORTANT — NOT CONFIGURED`）・`LOCATIONS_INSTRUCTIONS`（4 本に共通の説明）・`locationsHowTo`。
- 取り除いたもの: `resolveAllowedDirs`・`isPathAllowed`・`assertPathAllowed`・`allowedDirsStartupNote`・`OutsideAllowedDirsError`。

### CSDB をたどる深さと件数の上限（`csdb-source.ts`）

- `walkCsdbDirs` と `CSDB_WALK_LIMITS`（深さ 20・項目 100,000）を足し、CSDB の一覧・索引・`listDataModules`・`fingerprintDirs` が共通に使います。`node_modules` とドットで始まるフォルダーは見ず、シンボリックリンクはたどりません。上限で止まったときは `csdbWalkTruncationNote` の文を `CsdbIndex.walkNotes`・`DirectoryCsdbSource.truncated` で知らせます。

### テスト

- `src/locations.test.ts` を足し、`src/allowed-dirs.test.ts` を取り除きました。

### 移行の手順

1. CSDB を設定します。環境変数 `S1000D_CSDB_DIR`、または設定ファイル `~/.config/s1000d-stack/config.json` の `"csdbDirs": ["/absolute/csdb"]`。ツールの引数 `csdbDirs` に渡していたフォルダーを、ここに書きます。
2. CSDB の外のファイル（下書きの JSON・マニュアル・素材・レビューを頼まれた DM の写しなど）をツールに読ませるなら、入力の置き場所を設定します。`S1000D_INPUT_DIRS`（OS のパスの区切り文字で区切る）、または `"inputDirs": [...]`。読むだけの場所で、writer はここへ書き戻しません。
3. verify の `verify_csdb` でレポートをファイルに書き出すなら、レポートの出力先を設定します。`S1000D_REPORT_DIR`、または `"reportDir": "/absolute/reports"`。引数は `reportPath`（パス）から `reportFile`（出力先の中のファイル名。例 `2026-12-12/csdb.json`）に変わります。
4. `S1000D_ALLOWED_DIRS` と設定ファイルの `allowedDirs` を消します。もう読みません（残っていると、起動時と instructions の先頭で知らせます）。
5. MCP クライアントを起動し直します。

設定ファイルの相対パスは、設定ファイルのあるフォルダーを基準に解きます。環境変数と設定ファイルの両方にあれば、環境変数が勝ちます。

## 0.31.0 (2026-12-11)

MCP サーバーが、ツールの引数で受け取ったパスを読み書きできる場所を限定する仕組みと、Streamable HTTP で起動したときの認証を足しました。4 つの MCP サーバー（reader・writer・verify・brex）が共通に使います。XML でないファイルを渡されたときに、解析の誤りの文にファイルの中身が入らないようにしました。

### 読み書きしてよいフォルダー（`allowed-dirs.ts`）

- 環境変数 `S1000D_ALLOWED_DIRS`（OS のパスの区切り文字で区切る）と、設定ファイルの `allowedDirs` を読みます（`resolveStackConfig` の `allowedDirs`・`allowedDirsSource`）。
- `resolveAllowedDirs`・`isPathAllowed`・`assertPathAllowed`・`allowedDirsStartupNote` と、誤り `OutsideAllowedDirsError`（`reason: 'OUTSIDE_ALLOWED_DIRS'`、`argument`・`path`・`allowedDirs`）を足しました。
- 指定があるとき、パスはシンボリックリンクを解いた実際のパスで比べます。まだ無いパスは、存在する最も近い親の実際のパスに残りをつないで比べます。名前の前半だけが同じ隣のフォルダーは外とします。
- 相対パス・存在しないパス・フォルダーでないパスの項目は使いません（許可を増やしません）。使える項目が 1 つも無ければ、すべて断ります。
- 指定が無いとき（環境変数が空、設定ファイルの配列が空のときも）は制限しません。
- pdf-writer-mcp の `PDF_WRITER_ALLOWED_DIRS` と同じ考え方です。

### HTTP の認証（`http-auth.ts`）

- 環境変数 `S1000D_HTTP_TOKEN`（16 文字以上）があれば、`Authorization: Bearer <トークン>` を求めます（`resolveHttpAuth`・`bearerAuthResponse`・`isAuthorized`）。比べるときは、SHA-256 の値を `timingSafeEqual` で比べます。
- ループバック以外に束縛するときにトークンが無ければ、`HttpAuthConfigError` を投げます（起動させない）。誤りの文にトークンは入れません。
- `isLoopbackHost` を足しました。

### 解析の誤りの文

- `XmldomFontoxpathEngine.parse` は、先頭（BOM と空白を除く）が `<` でない文字列を解析せずに断ります（`Not an XML document: …`）。これまでは xmldom の誤りの文 `Unexpected content outside root element: '…'` に、最初の `<` より前の文字列がそのまま入っていました。
- xmldom の誤りの文のうち、文書要素の外の文字列は文字数だけにし、ほかの引用（タグ名・属性名など）は 64 文字までにします（`redactXmlParseMessage`）。

### テスト

- `src/allowed-dirs.test.ts`（10 件）・`src/http-auth.test.ts`（8 件）・`src/xml/xmldom-redact.test.ts`（7 件）を足しました。513 件が通ります（配布物を使うテストは除く）。

## 0.30.0 (2026-12-03)

照合と検証の結果の `target` に、DML・DDN・データ更新ファイル（UPF）・ICN メタデータファイル（IMF）・SCORM コンテンツパッケージの識別を入れるようにしました（[shuji-bonji/s1000d-stack#41](https://github.com/shuji-bonji/s1000d-stack/issues/41)、D-51）。これまでは、これらの文書の `target` にコードも発行番号も無く、XML を文字列で渡したときに、どの文書の結果かを結果から読み取れませんでした。

欄が増えるだけで、いまある欄の値は変わりません。

- `readNonDmIdent` は、ルートが `dml`・`ddn`・`dataUpdateFile`・`icnMetadataFile`・`scormContentPackage` の文書も読みます。返す型は `NonDmIdent` として公開しました。
  - `dmlCode`（`DmlCode`）: `identAndStatusSection/dmlAddress/dmlIdent/dmlCode`
  - `ddnCode`（`DdnCode`）: `identAndStatusSection/ddnAddress/ddnIdent/ddnCode`
  - `updateCode`（`UpdateCode`）: `updateIdentAndStatusSection/updateAddress/updateIdent/updateCode`。`objectIdentCode` と、`dmCode` と同じ 11 個の属性です。
  - `imfCode`（文字列）: `imfIdentAndStatusSection/imfAddress/imfIdent/imfCode` の `imfIdentIcn`。XSD の型が `xs:string` なので、ICN として分解せず、書かれた値のまま返します。
  - `scormContentPackageCode`（`ScormContentPackageCode`）: `identAndStatusSection/scormContentPackageAddress/scormContentPackageIdent/scormContentPackageCode`
  - `issueInfo`: 識別の `issueInfo`。`ddnIdent` と `commentIdent` には `issueInfo` がありません。
- 経路と属性は、Issue 4.0・4.1・4.2・7 の `xml_schema_flat/` の XSD で同じです（`update.xsd` は Issue 4.1 から、`icnmetadata.xsd` は Issue 4.2 からあります）。
- コードの要素が無い、または属性が 1 つでも欠けているときは、そのコードを付けません。`pm`・`comment` のこれまでの扱いと同じです。XSD の違反なので、XSD の検証で分かります。
- `BrexCheckReport.target` と `VerificationStatus.target` に、`dmlCode`・`ddnCode`・`updateCode`・`imfCode`・`scormContentPackageCode` を足しました。
- `BrexCheckReport.target` に `issueInfo` を足しました。データモジュールとパブリケーションモジュールでも入ります。`VerificationStatus.target.issueInfo` は、これまでもありました。DML・UPF・IMF・SCORM コンテンツパッケージでも入るようになります。
- `checkAgainstBrexLayers` の `target` にも、`checkAgainstBrexChain` と同じ識別が入ります。これまでは `dmCode` だけで、`pm`・`comment` のコードも入っていませんでした。
- `readTargetIdent` を足しました。`target` に載せる識別（`dmCode`、またはその文書のコードと発行番号）を 1 か所で読みます。
- `formatUpdateCode`（例: `UPF-S1000DLIGHTING-AAA-D00-00-00-00AA-00GA-D`）と `formatScormContentPackageCode`（例: `S1000DBIKE-06RT9-00001-00`）を足しました。
- 型 `UpdateCode`・`ScormContentPackageCode` を足しました。

`language`（UPF・SCORM コンテンツパッケージ）と `identExtension` は、`target` に入れていません。データモジュールの `target` にも入っていないためです。

### テスト

- 自作のテストを 8 件（`src/target-ident.test.ts`）、配布物を使うテストを 11 件（`src/target-ident.spec.test.ts`）足しました。配布物を使うテスト（`S1000D_SPEC_TESTS=1`）を含めて、566 件が通ります。

## 0.29.0 (2026-12-03)

データモジュール・パブリケーションモジュール・コメント以外の文書も、状態部の `brexDmRef` を読んで BREX に照合するようにしました（[shuji-bonji/s1000d-stack#39](https://github.com/shuji-bonji/s1000d-stack/issues/39)、D-50）。

> [!IMPORTANT]
> 既存の結果が変わります。
>
> - **DML・DDN・データ更新ファイル（UPF）・ICN メタデータファイル（IMF）・SCORM コンテンツパッケージで、`brexDmRef` を持つ文書。** これまでは、`brexDmRef` があっても読まず、`VerificationStatus.brex.state` は `not-run`（理由は `no brexDmRef in the document and no BREX layer was given`）でした。これからは、DM と同じように連鎖をたどって照合し、`passed`・`violations`・`incomplete` のどれかになります。
> - **`BrexCheckReport.passed`。** 照合した層が 1 つも無いとき、これまでは `true` でした。これからは `false` です。`brexDmRef` が無く、層も渡していない文書が当たります。`VerificationStatus.brex.state` は、これまでも `not-run` で、変わりません。
>
> DM・PM・コメントで、`brexDmRef` を持つ文書の結果は変わりません。

- `readBrexDmRefOf` は、`dmlStatus`・`ddnStatus`・`updateStatus`（ルートは `dataUpdateFile`）・`imfStatus`（ルートは `icnMetadataFile`）・`scormContentPackageStatus` の `brexDmRef` も読みます。XSD で `brexDmRef` を置ける状態部は、`dmStatus`・`pmStatus`・`commentStatus` と合わせて、この 8 つです（Issue 4.1・4.2・7 の XSD で確かめました。Issue 4.0 系は `dmStatus` だけです）。
- `BrexCheckReport` に `noBrexDmRef` を足しました（型は `NoBrexDmRef`）。`checkAgainstBrexChain` の結果で、文書に `brexDmRef` が無かったときだけ付きます。
  - `optional`: IMF。XSD は、`imfStatus` の `brexDmRef` を省くことを認めています。
  - `not-in-schema`: Issue 4.0 系の、データモジュール以外の文書。XSD に `brexDmRef` を置く場所がありません。
  - `missing`: それ以外。XSD は `brexDmRef` を求めています。
- `VerificationStatus.brex` に `noBrexDmRef` を足しました。`state` が `not-run` で、文書に `brexDmRef` が無かったときだけ付きます。
- `VerificationStatus.brex.reason` は、`optional` と `not-in-schema` のとき、`brexDmRef` が無いことが誤りではないと分かる文を続けます。文の先頭は、これまでと同じ `no brexDmRef in the document and no BREX layer was given` です。`missing` のときは、これまでと同じ文です。`noBrexDmRefReason` として公開しています。
- `brexDmRef` の無い IMF は、既定 BREX に照合しません。どの BREX に従うかはプロジェクトの決定で、仕様書にも根拠が見つかっていないためです。照合するには、これまでどおり層を名指しします（`extraLayers`）。
- `checkAgainstBrexLayers` も、層を 1 つも渡さなければ `passed` は `false` です。

### テスト

- 自作のテストを 6 件足しました（`src/brex/chain-status-parts.test.ts`）。配布物を使うテスト（`S1000D_SPEC_TESTS=1`）を含めて、547 件が通ります。

## 0.28.0 (2026-12-02)

`brexDmRef` に発行番号（`issueInfo`）が書かれているとき、その発行番号の BREX で照合するようにしました（[shuji-bonji/s1000d-stack#37](https://github.com/shuji-bonji/s1000d-stack/issues/37)、D-48）。本文の `dmRef` の解決と同じ動きです。発行番号は、S1000D の版（Issue）ではなく、BREX のデータモジュール自身の版です。

> [!IMPORTANT]
> 既存の結果が変わります。
>
> - **`brexDmRef` が、いちばん新しい版でない BREX を指している文書の照合。** これまでは、`brexDmRef` の発行番号を見ずに、同じ DMC の BREX のうち発行番号のいちばん大きいものに照合していました。これからは、書かれた発行番号の BREX に照合します。Issue 4.0 の配布物（サンプルとパッチを置いたフォルダー）では、`brexDmRef` を持つ 194 件のうち 72 件で、違反の数が変わりました（`passed` が違反 2 件になるなど）。
> - `brexDmRef` に発行番号が無い文書と、書かれた発行番号の BREX が無い文書は、これまでどおり発行番号のいちばん大きいものに照合します。

- `createBrexResolver`・`createDirectoryBrexResolver` は、`ref.issueInfo` があれば、その発行番号の BREX を返します。発行番号は数として比べます（`004` と `4` は同じ）。読んだ BREX は、DMC と発行番号の組ごとに覚えます。
- `BrexResolver` に、省略できる `availableIssues(dmCode)` を足しました（その DMC の BREX として置かれている発行番号の一覧）。上の 2 つの関数が作る解決器は、これを持ちます。自作の解決器は、持たなくても動きます。
- `resolveBrexChain` の結果に `selections[]` を、`BrexLayerReport` に `selection` を足しました（型は `BrexIssueSelection`）。層ごとに、`brexDmRef` が指した発行番号（`requested`）、照合に使った発行番号（`used`）、指した版が無く別の版を使ったこと（`requestedNotFound`）、もっと新しい版があること（`newerIssue`）、作業中の版で照合したこと（`inWork`）を返します。連鎖の 2 層目以降（BREX が持つ `brexDmRef`）にも、同じ決まりを当てます。
- `VerificationStatus.brex` に `layerIssues[]` を足しました（型は `BrexLayerIssue`。発行番号は `004-00` の形）。`brex.state` は、この 3 つの場合でも変えません（`passed` のまま）。
- `brexIssueNotes` は、`requestedNotFound`・`newerIssue`・`inWork` の層ごとに、注記の文を返します。`newerIssue` の注記は、「新しい版の決まりに沿っていることは分からない」と伝えます。
- 変えていないもの: `findDefaultBrex`（`brex` を省いたときの既定 BREX の選び方。発行番号のいちばん大きいもの）。違う S1000D の版の既定 BREX に照合しないこと（0.27.0）。

## 0.27.0 (2026-12-01)

既定 BREX を、文書の S1000D の版に合わせて扱うようにしました（[shuji-bonji/s1000d-stack#34](https://github.com/shuji-bonji/s1000d-stack/issues/34)、D-47）。既定 BREX は、その版の仕様書の決まりを書いたもので、版ごとに DMC が違います（システム差異コード）。

> [!IMPORTANT]
> 既存の結果が変わります。
>
> - **新しく作る文書の `brexDmRef`。** S1000D の版の違う配布物を並べて置いたフォルダーを `specDirs` に渡すと、これまでは、作る版にかかわらず、先に見つかった既定 BREX を `brexDmRef` に書いていました（Issue 4.0・4.1・4.2・7 を並べたフォルダーでは、Issue 7 の文書に Issue 4.0 の既定 BREX `S1000D-A-…`）。これからは、作る版の既定 BREX を書きます（Issue 7 の文書には `S1000D-J-…`）。作る版の既定 BREX が無ければ、別の版のものを代わりにせず、`brexDmRef` を省きます（`buildComment` は入力の誤りにします）。
> - **別の版の既定 BREX を名指しした文書の照合。** 文書か、連鎖の中の BREX が、文書と違う版の既定 BREX を `brexDmRef` で指しているとき、その既定 BREX には照合しません。`verifyDataModule` の `brex.state` は、これまでの `passed`（または `violations`）ではなく `incomplete` になり、`brex.missingIssue` が付きます。
> - `VerificationStatus.brex` に `defaultBrexReached` が増えます。
>
> 配布物を 1 つの版だけ置き、その版の文書を扱う環境では、`brexDmRef` と照合の結果は変わりません。

### 変更

- **`buildDataModule`・`buildComment` は、作る版の既定 BREX を探します。** `findDefaultBrex` に作る版を渡します。`notes` の文は、`brexDmRef: the default BREX of S1000D Issue 7 found at …` のように、既定 BREX の版を書きます。見つからないときの文には、見つかった別の版と、それを使わない理由を書きます。
- **`resolveBrexChain`・`checkAgainstBrexChain` は、連鎖の中の既定 BREX の版が文書の版と違うとき、その層を照合しません。** 文書の版は `xsi:noNamespaceSchemaLocation`、既定 BREX の版は、その BREX のデータモジュール自身の `xsi:noNamespaceSchemaLocation` から読みます。版は、パッチを外した元の版で比べます（下の `sameBaseIssue`）。Issue 4.0 の配布物には `S1000D_4-0` を宣言する既定 BREX が無く、Issue 4.1 の最新の既定 BREX は `S1000D_4-1-A` を宣言しているためです。
  - 比べるのは既定 BREX（`isDefaultBrexDmc`）だけです。プロジェクトの BREX が、文書と違う版のスキーマで書かれていても、照合します。BREX のデータモジュール自身の版は、CSDB のオブジェクトの版の 1 つで、文書と違ってよいためです（D-46）。
  - 既定 BREX の版が読めないときは、比べずに照合します。
  - `extraLayers` で渡した層は、呼ぶ側が名指しした層なので、版を比べずに照合します。
- **`verifyDataModule` は、上の場合に `brex.state` を `incomplete` にします**（ほかの層に違反があれば `violations`）。`brex.reason` は `issue-mismatch: …` です。照合した層が 0 でも、`not-run` にはしません。
- `isDefaultBrexDmc` を `src/dmc.ts` に移しました。`brex/index.js` からの書き出しは、これまでどおりです。

### 追加

- **`findDefaultBrex(dirs, engine?, { issue })`。** `issue` を渡すと、その版の既定 BREX だけを返します。版の違う既定 BREX しか無ければ `undefined` です。元の版が同じ既定 BREX が DMC を変えて複数あるとき（Issue 4.0 の Patch 4.0.1 の `A` と Patch 4.0.2 の `D`）は、文書と同じ版を宣言したものがある DMC を先にします。版を読めない既定 BREX は、版の合うものが無いときだけ返します。`issue` を省くと、これまでと同じです。
- **`findDefaultBrexes(dirs, engine?)`。** フォルダー群の中の既定 BREX を、すべて返します。
- **`BrexDocument.specIssue`。** BREX のデータモジュール自身が宣言する S1000D の版です（`readBrex` が読みます）。
- **`BrexCheckReport`・`BrexChain` の `defaultBrexReached` と `issueMismatch`。** `defaultBrexReached` は、照合した層の中に既定 BREX があるか。`issueMismatch`（`{ documentIssue, brexIssue, dmCode, issueInfo? }`）は、版の違う既定 BREX に照合しなかったときだけ付きます。そのとき `passed` は `false` です。
- **`VerificationStatus.brex` の `defaultBrexReached`・`missingIssue`・`mismatchedDefaultBrex`。** `missingIssue` は `{ needed: "4.2", found: ["7"] }` の形で、`needed` は文書の版、`found` は連鎖がつながっていた既定 BREX の版です（XSD の `schema.missingIssue` と同じ形）。`defaultBrexReached` は、照合を行ったとき（`not-run` 以外）に付きます。連鎖が、自分自身を参照する自作の BREX で終わったときは `false` で、`state` は `passed` のままです。
- **`brexIssueNotes(brex)`。** 上の 2 つの場合（版の違う既定 BREX に照合しなかった、連鎖が既定 BREX に届かなかった）に、MCP サーバーが `_notes` に入れる文を作ります。
- **`sameBaseIssue(a, b)`。** 2 つの版が、パッチを外した元の版で同じかを返します（`4.1` と `4.1.A`、`4.0.1` と `4.0.2` は同じ）。
- 型 `BrexIssueMismatch`・`FindDefaultBrexOptions`・`ResolveBrexChainOptions` を書き出しました。

### 行っていないこと

- `brexDmRef` の発行番号は、これまでどおり見ません。BREX は DMC だけで探し、発行番号のいちばん大きいものを使います。
- BREX の `incomplete` は、書き込みを止めません（s1000d-writer-mcp の書き込みの条件は XSD の結果です）。

### テスト

- 自作のテストを 18 件足しました（`src/brex/chain-issue.test.ts` に 13 件、`src/brex/locate.test.ts` に 4 件、`src/schema-location.test.ts` に 1 件）。`src/write/build.test.ts` と `src/write/write.spec.test.ts` の、`notes` の文の期待値を 1 か所ずつ直しました。
- 配布物を使うテストを 2 件足しました（`src/issues.spec.test.ts`）。Issue 4.0・4.1・4.2・7 を並べたフォルダーで、Issue 7・4.2・4.1・4.1.A・4.0・4.0.2 の文書の `brexDmRef` が、それぞれの版の既定 BREX（`J`・`F`・`E`・`E`・`A`・`D`）を指すことを確かめます。

## 0.26.0 (2026-12-01)

英字の付いたパッチの版（`S1000D_4-1-A`）を、元の版（`4.1`）と区別して読むようにしました（[shuji-bonji/s1000d-stack#36](https://github.com/shuji-bonji/s1000d-stack/issues/36)、D-46）。新しく作るときの既定の S1000D の版を、設定で決められるようにしました（[shuji-bonji/s1000d-stack#35](https://github.com/shuji-bonji/s1000d-stack/issues/35)、D-46）。

> [!IMPORTANT]
> 既存の結果が変わります。Issue 4.1 の配布物を置いた環境が対象です。
>
> - `S1000D_4-1-A` を宣言した文書（配布物では、Patch 4.1.A・B・C・E の既定 BREX の 4 件）は、`target.issue` と `schema.issue` が `4.1` ではなく `4.1.A` になり、Patch 4.1.A の XSD だけで検証します。Patch 4.1.A の XSD を置いていなければ、`schema-not-found`（`missingIssue.needed` は `4.1.A`）になります。
> - `S1000D_4-1` を宣言した文書は、Patch 4.1.A の XSD を使わなくなります。これまでは、Patch 4.1.A の XSD も Issue 4.1 の候補に入り、フォルダーの名前の順によっては先頭になって使われていました。Issue 4.1 の XSD を置いていなければ、`schema-not-found`（`missingIssue.needed` は `4.1`）になります。
> - 優先するフォルダー（`findSchemaDirs` の `preferred`、設定の `schemaDirs`）に Patch 4.1.A のフォルダーを選んでいても、`S1000D_4-1` を宣言した文書には使われなくなります。選んだフォルダーは、版の合う候補の中で先頭に移るだけです。
> - `findSchemaDirs` が返す Patch 4.1.A のフォルダーの `issue` は、`4.1` ではなく `4.1.A` になります（s1000d-verify-mcp の `list_schemas` の表示が変わります）。
>
> 数字のパッチ（`4.0.1`・`4.0.2`）と、Issue 4.2・5.0・6・7 の読み方は変わりません。

### 変更

- **`parseSchemaLocation` は、`S1000D_4-1-A` を `4.1.A` と読みます。** これまでは、数字の区切りだけを読み、`4.1` を返していました。英字は 1 字だけで、`S1000D_<版>` の区画がそこで終わるとき（次が `/`・`\`、または文字列の終わり）にパッチとして読みます。`S1000D_4-1-D_Bike-Samples` のようなフォルダー名の `-D` は読みません。英字は大文字にそろえます。
- **`readIssueFromXsd` は、`brex.xsd` の URL が `S1000D_4-1-A` のとき `4.1.A` を返します。** Patch 4.1.A の `brex.xsd` は、本文が `Issue number: 4.1`、URL が `S1000D_4-1-A` です。Patch 4.0.2 と同じく、URL のほうが細かいときは URL の版を使います。
- **`isIssueString` は、最後に英大文字 1 字のパッチが付いた版（`4.1.A`・`6.A`）を受け付けます。** `buildSchemaLocation("descript", "4.1.A")` は `…/S1000D_4-1-A/xml_schema_flat/descript.xsd` を返します。小文字（`4.1.a`）や 2 字以上（`4.1.AB`）は受け付けません。
- **`compareIssues` は、パッチの英字を比べます。** 先に数字の部分を比べ、同じなら、英字の無い版を前、英字どうしはアルファベットの順にします（`4.1` < `4.1.A` < `4.1.B` < `4.2`、`6` < `6.A` < `7`）。`4.1` と `4.1.A` は同じ版として扱いません。`locateXsd` は、この比べ方で文書の版と XSD の版を照らします。
- 版ごとの条件（`issueRulesFor`・`reasonForUpdateOnIssue001`、作る側の要素の表）は、`4.1.A` を `4.1` と同じ条件で扱います。条件の境目は `4.0`・`4.1`・`4.2` で、`4.1.A` は `4.1` と `4.2` の間に入るためです。コードは変えていません。
- `missingIssueHowTo` は、足りない版がパッチのとき（`4.1.A`・`4.0.2`）、その XSD が元の版の配布物の「Patches」の中にあることと、元の版の XSD とは別の版であることを書きます。

### 追加

- **`baseIssueOfPatch(issue)`。** パッチの版から元の版を返します（`4.1.A` → `4.1`、`4.0.2` → `4.0`）。パッチでなければ `undefined` です。
- **`resolveStackConfig` の `defaultIssue` と `defaultIssueSource`**（[#35](https://github.com/shuji-bonji/s1000d-stack/issues/35)）。新しく作るときの既定の S1000D の版です。環境変数 `S1000D_DEFAULT_ISSUE`（`DEFAULT_ISSUE_ENV`）、無ければ設定ファイルの `"defaultIssue": "4.2"` から読みます。設定ファイルには文字列で書きます。版として読めない値（`"Issue 4.2"`、数の `4.2` など）は使わず、`warnings` に書きます。環境変数の値が版として読めないときは、設定ファイルの値を使います。
- **`resolveBuildIssue(argument, config)`。** 新しく作るときの版を、呼び出しごとの指定、設定の `defaultIssue`、組み込みの既定（`DEFAULT_BUILD_ISSUE`、Issue 7）の順で決め、`{ issue, source, note }` を返します。`source` は `argument`・`env`・`config`・`default` のどれか、`note` は、作った版と、それがどこから決まったかを書いた文です。型 `ResolvedBuildIssue`・`BuildIssueSource` を書き出しました。
- `buildDataModule`・`buildComment` は、設定を読みません。これまでと同じく、`options.issue` を省くと Issue 7 で作ります。設定を読んで版を渡すのは、呼ぶ側（s1000d-writer-mcp）です。既にある文書の読み取り・検証・編集は、設定の版と照らしません（D-46）。

### テスト

- 自作のテストを 9 件足しました（`src/schema-location.test.ts` に 4 件、`src/verify/verify.test.ts` に 1 件、`src/stack-config.test.ts` に 4 件）。`src/issue-rules.test.ts` の 1 件に、`4.0.2` と `4.1.A` を足しました。
- 配布物を使うテスト（`src/issues.spec.test.ts`）の、Issue 4.1 の XSD の版の期待値を `['4.1.A', '4.1', '4.1']` に直しました。Bike Samples の 103 件が valid であることは変わりません。

## 0.25.0 (2026-11-30)

> [!NOTE]
> 0.24.0 は公開していません。版を上げる操作が 2 回重なったため、この変更は 0.25.0 として公開しました。

文書の版と違う版の XSD では、検証しないようにしました（[shuji-bonji/s1000d-stack#33](https://github.com/shuji-bonji/s1000d-stack/issues/33)）。

> [!IMPORTANT]
> 既存の結果が変わります。配布物を 1 つの版しか置いていない環境で、別の版の文書を検証すると、これまでは `schema.state` が `valid` か `invalid` でしたが、`schema-not-found` になります。文書の版の配布物を置くと、元どおり検証します。

### 変更

- **`locateXsd` は、`xml_schema_flat/` の候補が 1 つでも、文書の版と XSD の版が違えば `issue-mismatch` で断ります。** これまでは、候補が 1 つなら版を比べずに使っていました。Issue 4.0 の文書に対して Issue 7 の XSD しか無いときも検証し、`verifyDataModule` は `schema.state: "valid"` を返していました。`target.issue`（`4.0`）と `schema.issue`（`7`）を見比べない限り、別の版で検証したことに気付けませんでした。Issue 4.0 の文書が Issue 7 の XSD に通っても、Issue 4.0 に沿っていることは分かりません。
- 文書の版は、これまでと同じく `options.issue`、無ければ `xsi:noNamespaceSchemaLocation` の `S1000D_<版>` から読みます。XSD の版は `brex.xsd` から読みます。`"7"` と `"7.0"` は同じ版として扱います。

### 追加

- **`LocateXsdResult`（断ったとき）の `missingIssue`。** `issue-mismatch` で文書の版が読めたときに、`{ needed: "4.0", found: ["7"] }` の形で返します。`needed` は文書の版（この版の配布物が要ります）、`found` は見つかった XSD の版です。`message` にも同じ内容を文で書きます。
- **`VerificationStatus.schema.missingIssue`。** `verifyDataModule` が、上の値をそのまま入れます。`schema.state` は `schema-not-found`、`schema.reason` は `issue-mismatch: …` です。
- **`issueNotCompared`（`LocateXsdResult` と `VerificationStatus.schema`）。** 文書の版か XSD の版が読めず、比べられないまま XSD を使ったときに付きます。値は `document`（文書の版が読めない）・`schema`（XSD の版が読めない）・`both` です。この場合は、これまでと同じくその XSD で検証します。使った XSD が文書の版のものかどうかは、確かめられていません。
- **`schemaIssueNotes(schema, specDir?)` と `missingIssueHowTo(needed, specDir?)`。** 上の 2 つの場合に、MCP サーバーが `_notes` に入れる文を作ります。足りない版があるときは、検証していないこと、足りない版、配布物を入手して置くまでの操作（入手先は `S1000D_DOWNLOADS_URL`、置く場所は `S1000D_SPEC_DIR` の下、確かめ方は s1000d-verify-mcp の `list_schemas`）を書きます。verify・writer・reader の 3 つのサーバーが同じ文を返すために、core に置きました。
- 型 `MissingIssue` を書き出しました。

### テスト

- 自作のテストを 5 件足し、1 件を書き換えました（`src/verify/verify.test.ts`）。
- Issue 4.0・4.1・4.2 の配布物を使うテストを 4 件足しました（`src/revision/issue-4x.spec.test.ts`。`S1000D_SPEC_ROOT` から読みます）。動きは変わりません。
  - 手順を持つ DMC（Issue 4.0 は 32 件、4.1 と 4.2 は 37 件）で、`status` の版への `marking` を `issue-type-not-markable` で断り、`changed` の版には印が付くこと（[shuji-bonji/s1000d-stack#30](https://github.com/shuji-bonji/s1000d-stack/issues/30)）。
  - Issue 4.0 の `001-01` に更新の理由を足すと、`knownViolations[]` が返り、Issue 4.0 の既定 BREX の照合も同じ決まりの違反を 1 件だけ返すこと。足す前は 0 件です（[shuji-bonji/s1000d-stack#31](https://github.com/shuji-bonji/s1000d-stack/issues/31)）。

## 0.23.0 (2026-11-30)

版（発行番号）まわりの直しを 3 つ入れました。どれも、発行の操作（0.22.0）の設計のときに見つけたものです。

### 修正

- **同じ DMC・PMC の版を、発行番号と作業中番号の数の順で並べます**（[shuji-bonji/s1000d-stack#32](https://github.com/shuji-bonji/s1000d-stack/issues/32)）。これまでは、番号をつないだ文字列の順で比べていました。3 桁どうしなら結果は同じですが、`999` と `1000` では順が逆になり、`999` の方を新しい版として返していました。`CsdbIndex.findDataModules`・`findPublicationModules` と、`findDataModules`（`csdb.ts`）を直しました。4 桁以上の発行番号を書けるのは Issue 7 だけなので、影響するのは Issue 7 の CSDB だけです。
- **`editContent` の `marking` が、変更の印を持てる `issueType` を、文書の S1000D の版に合わせて判定します**（[shuji-bonji/s1000d-stack#30](https://github.com/shuji-bonji/s1000d-stack/issues/30)）。これまでは、どの版でも `changed`・`status`・`rinstate-changed`・`rinstate-status` を受け付けていました。Issue 4.0〜4.2 の既定 BREX では、変更の印を持てるのは `changed`・`rinstate-changed` だけです。Issue 4.0〜4.2 の文書で、`issueType` が `status`・`rinstate-status` の版に `marking` を渡すと、`issue-type-not-markable` で断ります。Issue 7 の文書の動きは変わりません。

### 追加

- **結果の `knownViolations[]`。** 断らずに行った操作の結果が、対象の S1000D の版の決まりに違反すると分かっているときに、`notes` の文とは別に返します（[shuji-bonji/s1000d-stack#31](https://github.com/shuji-bonji/s1000d-stack/issues/31)）。項目は `code`・`specIssue`・`rule`・`message` です。同じ文を `notes` にも入れ、文の先頭を `VIOLATION` にしています。いま返すのは 1 種類（`reason-for-update-on-issue-001`）です。
  - Issue 4.0 系（4.0・4.0.1・4.0.2）は、発行番号が `001` のデータモジュールに `reasonForUpdate` を置くことを、作業中の版でも認めていません（仕様書の Chap 3.9.5.2.1.1 Para 2.1 と、既定 BREX）。`001-00` を直した `001-01` に変更の印を付けるには理由が要るので、**断らずに足し、違反であることを返します**（`editContent` の `marking.reason`、`addReasonForUpdate`）。違反は、`002-00` として発行すると無くなります。
  - Issue 4.1 は、`001-00`（発行済みの版）だけを違反にします。`reasonForUpdate` を持つ `000-NN` を `001-00` として発行したとき（`releaseIssue`）に、Issue 4.0 系と 4.1 で返します。
  - Issue 4.2 以降には、この決まりがありません。
- `reasonForUpdateOnIssue001(specIssue, issueInfo)`: 上の判定だけを行う関数です。
- `issueRulesFor(specIssue)`: 対象の S1000D の版ごとの条件（変更の印を持てる `issueType`、XSD に書ける発行番号の上限、確かめた版かどうか）を返します。`releaseIssue` と `editContent` が、同じ表を使います。
- `compareIssueInfo(a, b)`: 2 つの版の前後を、数として比べます。

### 注意

- `MARKABLE_ISSUE_TYPES` は、Issue 7 の値のまま残しています。版ごとの値は `issueRulesFor` で得てください。
- `buildDataModule` の `issuePolicy` は、Issue 4.0〜4.2 を対象にしたときも、`999` の次を `1000` と書きます（その版の XSD では書けません）。直していません。

### テスト

- 自作のテストを 15 件足しました（`src/issue-rules.test.ts` の 9 件、`src/revision/revision.test.ts` の 5 件、`src/revision/release.test.ts` の 1 件）。

## 0.22.0 (2026-11-29)

作業中の版を発行する操作を足しました（[shuji-bonji/s1000d-stack#29](https://github.com/shuji-bonji/s1000d-stack/issues/29)。s1000d-stack の DECISIONS の D-44、設計は `docs/design/core-release-issue.md`）。0.15.0 の `startRevision` で始めた作業中の版を、発行済みの版にできます。

### 追加

- **`releaseIssue(xml, options)`。** 作業中の版（`inWork` が `00` でない DM・PM）の XML から、発行済みの版の XML を作ります。
  - `issueNumber` を 1 つ上げ、`inWork` を `00` にし、`issueDate` を入力の日付にします（`000-NN` は `001-00`、`005-01` は `006-00` になります）。書き換えるのは、その属性の値の範囲だけです。
  - `options.issueDate`（`YYYY-MM-DD`）は必須です。発行日の意味はプロジェクトが決めるので（BRDP-S1-00049）、実行した日で補いません。
  - `options.qualityAssurance` は必須です。`"unverified"`、`{ first, second? }`（`tabtop`・`onobject`・`ttandoo`）、`"keep"`（書かれているまま）のどれかを渡します。検証したという事実は、core が作りません。書かれている形が渡された形と同じなら、文字列を変えません。
  - `issueType` は変えません。`new` のまま始めた `001-NN` を発行するときだけ、`options.issueType`（`changed`・`revised`・`status`）が必須です。ほかのときに渡すと断ります。
  - 変更の印と `reasonForUpdate` は変えません（次の `startRevision` が取り除きます）。
  - 結果は `released`、`xml`、`refusals[]`、`previous`、`issueInfo`、`issueType`、`issueDate`、`qualityAssurance[]`、`specIssue`、`fileName`（DM のときだけ）、`notes` です。ファイルは書きません。
- **発行すると既定 BREX の違反になる組を、発行後の版の番号で確かめて断ります。** 条件は、文書の `xsi:noNamespaceSchemaLocation` から読んだ S1000D の版に合わせます。

  | `refusals[].reason`            | 条件                                                                                                                                                                                                                                               |
  | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `change-marks-need-issue-type` | 変更の印か `changeInline` があり、`issueType` が、その版で変更の印を持てる値でない（属性が無い場合を含む）。持てる値は、Issue 7 では `changed`・`status`・`rinstate-changed`・`rinstate-status`、Issue 4.0〜4.2 では `changed`・`rinstate-changed` |
  | `reason-for-update-missing`    | DM で、発行後の `issueNumber` が `002` 以降、`issueType` が `changed` 以外で、`reasonForUpdate` が 1 つも無い（BREX-S1-00038）                                                                                                                     |
  | `issue-number-overflow`        | 発行後の `issueNumber` を、その版の XSD に書けない（Issue 4.0〜4.2 は `999` の次、Issue 7 は `99999` の次）                                                                                                                                        |

  ほかに断る場合は、`not-in-work`（`inWork` が `00`）、`unsupported-issue-type`（`deleted`・`rinstate-*`）、`issue-date-input-error`、`issue-type-input-error`、`quality-assurance-input-error`、`no-quality-assurance`、`multiple-quality-assurance`、`no-issue-info`、`no-issue-date`、`xml-not-well-formed`、`ranges-unavailable`、`internal-mismatch` です。Issue 5.0・6 と、版を読めない文書では、Issue 7 の条件を使い、`notes` で知らせます。

- **`startRevision` の `options.qualityAssurance`。** `"unverified"` を渡すと、`qualityAssurance` を `unverified` に戻します。変更して検証のやり直しが要る DM は `unverified` に戻す、という決まり（仕様書の Chap 3.7 Para 2.3）のための入力です。やり直しが要るかは書き手が決めるので、省略したときはこれまでと同じに、`qualityAssurance` を変えません。`qualityAssurance` が無い・2 つ以上ある文書に渡すと、`no-quality-assurance`・`multiple-quality-assurance` で断ります。
- `startRevision` の結果に、書かれている `qualityAssurance[]` を足しました。

### 変更

- `startRevision` の `notes` の文を変えました。`qualityAssurance` を変えなかったときに、検証済みと書かれたままであることと、Chap 3.7 Para 2.3 の決まりを書きます。

### 扱っていないもの

- DML と、ほかの DM・PM が持つ参照（`dmRef`・`pmRef` の `issueInfo`）は書き換えません。
- 削除と復帰の版（`issueType` が `deleted`・`rinstate-*`）は発行できません。
- `editContent` の `issue-type-not-markable` は、Issue 7 の条件のままです（Issue 4.x では、変更の印を持つ `status` の版が既定 BREX の違反になります。[shuji-bonji/s1000d-stack#30](https://github.com/shuji-bonji/s1000d-stack/issues/30)）。

### テスト

- 自作の DM のテストを 23 件足しました（`src/revision/release.test.ts`）。
- 配布物を使うテストを 2 件足しました（`src/revision/release.spec.test.ts`）。Bike Samples の DMC・PMC 110 件のうち、作業中の版を始められる 107 件を発行できます。発行した DMC 103 件は、XSD のエラーも、版と印に関わる既定 BREX のルール（BREX-S1-00030・00032・00033・00036・00038）の違反も、元の版より増えません。

## 0.21.0 (2026-11-29)

S1000D Issue 7 の「内容を管理する機関」（`controlAuthority`）を、読み書きできるようにしました（[shuji-bonji/s1000d-stack#26](https://github.com/shuji-bonji/s1000d-stack/issues/26)）。0.20.0 で対応した Issue 4.0〜4.2 の `authorityName`・`authorityDocument` に当たる、Issue 7 の仕組みです。

### 追加

- **下書きに、内容を管理する機関の一覧（`DraftDataModule.controlAuthorities`）と、節点からの参照（`DraftNode.controlAuthorityRefs`）を足しました。**
  - `controlAuthorities: [{ id, type, source?, value?, text? }]` は、`dmStatus`（PM は `pmStatus`）の `security` の後ろに `controlAuthorityGroup/controlAuthority` として書きます。`type` が `controlAuthorityType`（`cat01`〜`cat99`）、`source` が `controlAuthoritySource`、`value` が `controlAuthorityValue`、`text` が `controlAuthorityText/para` です。
  - 節点の `controlAuthorityRefs: ["<id>", …]` は、その節点の要素の属性 `controlAuthorityRefs` になります。
  - `type` は必須で、既定の値はありません。`cat01` などの意味はプロジェクトが決めるので、組み立てる側は選びません。
  - `schema/draft.schema.json` にも足しました。
- **Issue 4.0〜4.2 の `authority` とは、別の項目にしました。** Issue 7 では、機関を識別・状態部に 1 回定義して、内容部から id で指します。必須の `controlAuthorityType` に当たるものが Issue 4.x に無く、1 つの節点が複数の機関を指せるので、`authority: { name, document? }` からは作れません。
- **書けないときは、組み立てずに `DraftInputError` にします**（s1000d-stack の DECISIONS の D-43）。

  | 場合                                                                                         | 位置                                            |
  | -------------------------------------------------------------------------------------------- | ----------------------------------------------- |
  | 対象の版が Issue 4.2 以前（`controlAuthorityGroup` と `controlAuthorityRefs` が XSD に無い） | `/controlAuthorities`、`…/controlAuthorityRefs` |
  | `controlAuthorities` に無い id を指している                                                  | `…/controlAuthorityRefs[n]`                     |
  | `controlAuthorityRefs` を持てない要素になる節点                                              | `…/controlAuthorityRefs`                        |
  | `id` が無い・XML の名前でない・文書の中で重なる                                              | `/controlAuthorities[n]/id`                     |
  | `type` が無い・`cat01`〜`cat99` でない                                                       | `/controlAuthorities[n]/type`                   |
  | 知らない項目がある                                                                           | `/controlAuthorities[n]/<項目>`                 |

  属性を持てる要素の名前は `CONTROL_AUTHORITY_ELEMENTS`（`src/write/content/control-authority-elements.ts`。Issue 7 の XSD の descript・proced・process・fault・pm から取り出した 234 個）にあります。Issue 4.x と違い、`para` にも付けられます。

- Issue 7 向けの下書きで `authority` を使ったときの誤りの文で、`controlAuthorities` と `controlAuthorityRefs` を案内します。
- `editContent` の insert の節点でも `controlAuthorityRefs` を書けます。指せるのは、編集する文書に既にある `controlAuthority` の id です。機関の一覧そのものを足す・変える編集は、ありません。
- **読み取りの結果に足しました。**
  - `readDataModuleInfo` の `identAndStatus.controlAuthorities`: `dmStatus/controlAuthorityGroup` の `controlAuthority` を、並びの順に返します（`id`・`type`・`source`・`value`・`text`・`dmRef`・`symbols`・`applicRefId`・`attrs`）。値は解釈しません。
  - 本文の節点（`ContentNode`）の `controlAuthorityRefs: string[]`。これまで `attrs` に入っていた節点では、`attrs` からは外れます。

### テスト

- 配布物付きのテスト（`src/issues.spec.test.ts`）で、`controlAuthorities` と `controlAuthorityRefs` を付けた下書き（説明の節と段落、手順、故障探求の手順、PM の項目）が Issue 7 の XSD で `valid` になることと、Bike Samples の DM 1 件（機関 5 つ、参照のある手順 4 つ）を読めることを確かめます。

## 0.20.0 (2026-11-29)

S1000D Issue 4.0〜4.2 で作れるものを広げました（s1000d-stack の DECISIONS の D-43。[shuji-bonji/s1000d-stack#26](https://github.com/shuji-bonji/s1000d-stack/issues/26)・[#28](https://github.com/shuji-bonji/s1000d-stack/issues/28)）。

### 追加

- **管理された内容の印（`authorityName`・`authorityDocument`）を、Issue 4.0・4.1・4.2 向けに書けるようにしました**（[shuji-bonji/s1000d-stack#26](https://github.com/shuji-bonji/s1000d-stack/issues/26)）。データを受け取った組織が足した内容のように、書いた組織とは別の組織が管理する内容に付ける属性です。Issue 7 の XSD には無く、`controlAuthority` に置き換わっています。
  - 下書きの節点（`DraftNode`）に `authority: { name, document? }` を足しました。`name` が `authorityName`、`document` が `authorityDocument` になります。`schema/draft.schema.json` にも足しました。
  - 書けるのは、その版の XSD で `authorityName` を持つ要素になる節点です（節の `levelledPara`、手順の `proceduralStep`、故障探求の手順、表、図、定義リストの項目、参照など）。要素の名前と、付けられるようになった版の対応は `AUTHORITY_ELEMENTS`（`src/write/content/authority-elements.ts`。Issue 4.0・4.1・4.2 の XSD から取り出した 79 個）にあります。`pmEntry` は Issue 4.1 からです。
  - **書けないときは、組み立てずに `DraftInputError`（位置は `…/authority`）にします。** 対象の版が Issue 4.2 より後のとき（`issue` を省いたときの Issue 7 を含む）と、その版で `authorityName` を持てない要素になる節点（`para` など）のときです。属性を書かずに組み立てることはしません。
  - `editContent` の insert の節点でも同じです。対象の版は、編集する文書の `xsi:noNamespaceSchemaLocation` から読みます。書けないときは、`refusals` に `draft-input-error` で返し、文書は変えません。
  - Issue 7 の `controlAuthority` は書きません（未対応）。
- **読み取りの結果の節点（`ContentNode`）に、`authority: { name?, document? }` を足しました。** `authorityName`・`authorityDocument` のどちらかが書かれている要素に付きます。これまで `attrs` に入っていた節点（`attrs` を返す種類）では、`attrs` からは外れ、`authority` に入ります。

### 変更

- **Issue 4.1 より前の版（4.0・4.0.1・4.0.2）でも、パブリケーションモジュールとコメントを組み立てます。** 0.19.0 では、`pmStatus` と `commentStatus` に `brexDmRef` が無い版だという理由で、`DraftInputError`（`/kind`）と `CommentInputError`（`/options/issue`）にしていました。これらの版では `brexDmRef` を書かずに組み立て、書かなかったことを `notes` に入れます。
  - 下書き（`draft.brexDmRef`）やコメントの入力（`input.brexDmRef`）で `brexDmRef` を明示しているときは、組み立てずに入力の誤り（位置は `/brexDmRef`）にします。書き手が指定した参照を、黙って落とさないためです。
  - コメントは、`brexDmRef` を省くと CSDB の既定 BREX を探して使いますが、これらの版では探しません（既定 BREX が見つからなくても誤りにしません）。
  - データモジュール（説明・手順・プロセス・故障探求）の `dmStatus` には、これらの版でも `brexDmRef` を書きます。動きは変わりません。

### 修正

- **版の違う XSD を同じプロセスで続けて検証しても、import 先の XSD が前の版のものにならないようにしました。** libxml2 の検証器に渡す import 先（`xlink.xsd`・`rdf.xsd` など）を、フォルダーをまたいで足し続けていたため、Issue 7 の XSD を使ったあとに Issue 4.x の `comment.xsd` を読むと、Issue 7 の `xlink.xsd` が使われ、XSD を読み込めずに `xsd.ran: false` になることがありました。XSD を読み込む前に、そのフォルダーのファイルだけを渡した状態にします。1 つの版だけを検証するときの結果は変わりません。

### テスト

- 配布物付きのテスト（`src/issues.spec.test.ts`）で、Issue 4.0 の PM とコメントを組み立て、Issue 4.0 の XSD で `valid` になることを確かめます。Issue 4.0 で入力の誤りになるのは、プロセス DM の節の題名だけです。
- 同じテストで、`authority` を付けた下書き（説明の節、手順、故障探求の手順）を Issue 4.0・4.1・4.2 向けに組み立て、それぞれの版の XSD で `valid` になることを確かめます。

## 0.19.0 (2026-11-28)

S1000D Issue 4.2・4.1・4.0 の配布物で動かした結果（s1000d-stack の `docs/notes/issue-4.2-survey.md`・`issue-4.0-4.1-survey.md`、Issue [shuji-bonji/s1000d-stack#14](https://github.com/shuji-bonji/s1000d-stack/issues/14)）を受けた変更です。

### 修正

- **`findDefaultBrex` は、同じ DMC の既定 BREX が版を変えて複数あるとき、発行番号（同じなら作業中の番号）がいちばん大きいものを返します。** これまでは、条件に合う最初のファイルを返していました。Issue 4.2 の配布物には、元の `001-00` と Patch 4.2.B の `002-00` があり、`brex` を省いた `locateBrex` は `001-00` を、`brexDmRef` をたどる `createBrexResolver` は `002-00` を使っていました。DMC の違う既定 BREX（版の違う配布物を並べて置いたとき）の間では比べず、これまでどおり先に見つかった DMC のものを返します。既定 BREX が 1 つだけのとき（Issue 7 の配布物）の結果は変わりません。

- **先頭に BOM（U+FEFF）がある XML を読めるようにしました**（[shuji-bonji/s1000d-stack#23](https://github.com/shuji-bonji/s1000d-stack/issues/23)）。これまでは、`defaultXmlEngine.parse` が整形式でないとして断り、検証は `wellFormed: false`、読み取りは誤りになっていました。XML の読み取りと XSD の検証器に渡す前に、BOM を取り除きます。元の文字列は変えません。`editContent`・`startRevision`・`addReasonForUpdate`・`applySegments` は BOM を残し、BOM の無い XML のときと同じ所だけを書き換えます。骨組みのハッシュ（`skeletonHash`）は、BOM の有無で変わりません。`stripBom` を公開しました。Issue 4.0 の Bike data set（XML 195 件のうち 126 件が BOM で始まる）で、読めない文書が 0 になることを確かめました。
- **`findSchemaDirs` が、同じ XSD の写しを 1 つにまとめ、見つける順を名前の順に固定します**（[shuji-bonji/s1000d-stack#25](https://github.com/shuji-bonji/s1000d-stack/issues/25)）。
  - 中身が 1 バイトも違わないフォルダー（データ辞書の中の写しなど）は、先に見つかった 1 つだけを返し、ほかの場所を `alsoAt` に入れます。データ辞書のフォルダーは後に見るので、XML Schema Package の側が残ります。`SchemaDir` に、中身の指紋（`fingerprint`）を足しました。
  - 絶対 URL で import している XSD のフォルダー（Issue 7 のデータ辞書の中の写し）は、フォルダー名によらず除きます。`data_dictionary` で始まる名前のフォルダーを読まずに除く動きは、そのままです。
  - `readIssueFromXsd` は、`brex.xsd` の URL の版が「Issue number」の版より細かいとき、URL の版を返します。Issue 4.0 の Patch 4.0.2 の XSD（「Issue number: 4.0」、URL は `S1000D_4-0-2`）は、`4.0.2` になります。
  - `locateXsd` は、同じ版で中身の違うフォルダーがほかにあるとき、使わなかったものを `otherCandidates` で返します。使うのは、これまでどおり見つかった順の先頭です。
  - `locateXsd` は、文書に版が書かれていないとき、その名前の XSD を持つフォルダーが 1 つだけなら、それを使います。
  - **どのフォルダーを優先するかを、利用者が選べます。** `findSchemaDirs` の `options.preferred` に挙げたフォルダー（`xml_schema_flat/` そのものか、それを含むフォルダー）を、結果の先頭へ移します（`preferred: true`）。中身が同じ写しがあるときは、選んだ側を残します。設定は、環境変数 `S1000D_SCHEMA_DIR`（区切り文字で複数）か、設定ファイルの `"schemaDirs"` から `resolveStackConfig().schemaDirs` に読みます。指定が無ければ、名前の順のままです。

### 追加

- **`buildDataModule` と `buildComment` に、対象とする S1000D の版の指定（`options.issue`）を足しました。** `"4.2"` を渡すと、`xsi:noNamespaceSchemaLocation` が `http://www.s1000d.org/S1000D_4-2/xml_schema_flat/<種類>.xsd` になります。省くと、これまでと同じ Issue 7 の URL です。変わるのは URL だけで、組み立てる要素と属性は Issue 7 のものと同じです。Issue 4.2・4.1・4.0 に置けないと分かっているものは、下のとおり入力の誤りにします。それ以外の版（5.0・6 など）では調べないので、その版の XSD での検証で確かめます。`"7"` 以外を渡したときは、`notes` にこのことを書きます。版の書き方として読めない値（`"4-2"` など）は、`DraftInputError`・`CommentInputError`（`/options/issue`）にします。
- **対象の版に置けないと分かっているものは、組み立てずに入力の誤りにします**（s1000d-stack の DECISIONS の D-43。[shuji-bonji/s1000d-stack#26](https://github.com/shuji-bonji/s1000d-stack/issues/26)・[#27](https://github.com/shuji-bonji/s1000d-stack/issues/27)・[#28](https://github.com/shuji-bonji/s1000d-stack/issues/28)）。その要素を出さずに組み立てることはしません（書き手が気付かないまま内容が消えないようにするため）。
  - プロセス DM の節（`dmNode` になる `section`）の題名: Issue 4.2 より前の版では `DraftInputError`（位置は `…/title`）。`dmNode` に `title` を置けるのは Issue 4.2 からです。
  - パブリケーションモジュール: Issue 4.1 より前の版では `DraftInputError`（`/kind`）。`pmStatus` に `brexDmRef` があるのは Issue 4.1 からです。
  - コメント: Issue 4.1 より前の版では `CommentInputError`（`/options/issue`）。理由は同じです。
  - Issue 4.2 では、自作の下書き 6 件（説明 2、手順、プロセス、故障探求、PM）がそのまま Issue 4.2 の XSD に通り、誤りにするものはありませんでした。組み立てる側が書く要素名と属性名は、すべて Issue 4.2 の XSD にあります。
  - 版の前後を比べる `compareIssues` を公開しました。
- 結果（`BuildResult`・`CommentBuildResult`）に、対象にした版（`issue`）を足しました。発行番号の `issueInfo` とは別のものです。
- **`readContent`・`readContentFromXml` の結果に、内容部の先頭の参照の一覧（`refs`）を足しました**（[shuji-bonji/s1000d-stack#24](https://github.com/shuji-bonji/s1000d-stack/issues/24)）。`content/refs` に書かれた参照を、書かれた順に返します。`content/refs` が無い DM には付きません。これまでは、この一覧の `dmRef` が題名（`dmRefAddressItems/dmTitle`）を持っていても、結果のどこにも入らず、`notReadElements` にも出ませんでした。Issue 4.0 の Bike data set で 94 個、Issue 4.1 で 69 個のテキスト節点を落としていたのが、どちらも 0 になりました。`blocks` は変わりません。
- **Issue 4.0 の DML を読めるようにしました**（[shuji-bonji/s1000d-stack#28](https://github.com/shuji-bonji/s1000d-stack/issues/28)）。Issue 4.0 では、項目の要素が `dmEntry`、属性が `dmEntryType` です（Issue 4.1 から `dmlEntry`・`dmlEntryType`）。`readDml` は、どちらも同じ行（`DmlEntry`）として返します。これまでは、Issue 4.0 の DML の項目を 1 つも読めませんでした。
- 版とスキーマ名から URL を作る `buildSchemaLocation`、版の書き方を確かめる `isIssueString`、既定の版 `DEFAULT_BUILD_ISSUE`（`"7"`）を公開しました。`buildSchemaLocation` は `parseSchemaLocation` の逆です。

### テスト

- **配布物付きのテストに、Issue 4.0・4.1・4.2・7 の Bike のサンプルの数を足しました**（`src/issues.spec.test.ts`。[shuji-bonji/s1000d-stack#27](https://github.com/shuji-bonji/s1000d-stack/issues/27)・[#28](https://github.com/shuji-bonji/s1000d-stack/issues/28)）。版ごとに、XML の数、BOM で始まる数、XSD で `valid` になる数、見つかる XSD の版、既定 BREX、本文を構造として読む DM の数とテキスト節点の数を固定します。読めない文書と、読み取りの結果に無いテキスト節点は、どの版でも 0 です。同じファイルで、自作の下書きを版を指定して組み立て、その版の XSD にかけます（誤りにならずに組み立てられたものは、Issue 4.2・4.1・4.0 のどれでも `valid`）。配布物の場所は `S1000D_SPEC_ROOT`（既定は `../../specs/s1000d`）で、無い版は飛ばします。
- 配布物付きのテスト（`S1000D_SPEC_TESTS=1`）の `brex-known-refs.test.ts` の (d) が、0.16.0 から落ちていました。仕様書への参照を未解決に数えなくなったのに、期待する数が古いままでした。期待する数を直しました。

## 0.18.0 (2026-11-24)

### 追加

- **`reconcileDml` の `notListed` の行に、そのファイルの版（`issueInfo`）を足しました。** これまでは `path`・`fileName`・`target` だけで、版はファイル名から読むしかありませんでした（Grok Build の試用の所見 F-11。hub の `eval/hosts/grok-build/reports/2026-11/FINDINGS.md`）。CSDB の索引が版を持たないオブジェクトには付きません。これまでの項目は変わりません。

### 修正

- `pmc.ts` の冒頭のコメントが、PMC の決まりの出典を Chap 4.3.4 と書いていたのを、Chap 4.9.2 に直しました（Issue 7）。動きは変わりません。

## 0.17.0 (2026-11-24)

### 追加

- **このパッケージの名前と版を返す `CORE_INFO`（`{ name, version }`）を公開しました。** `package.json` の `name`・`version` を、実行時に読んで返します。MCP が応答の `_server.core` に、実際に読み込まれている core の版を載せるために使います（hub の DECISIONS の D-38、Issue [shuji-bonji/s1000d-stack#12](https://github.com/shuji-bonji/s1000d-stack/issues/12)）。

## 0.16.0 (2026-11-24)

Grok Build の試用で見つかった、検証状態の参照の数え方の食い違いを直しました。

### 変更（検証状態の値が変わります）

- **`VerificationStatus.references` は、仕様書（モデル識別コード `S1000D`）への `dmRef` を未解決に数えません。** これまでは、ビジネスルール文書などが仕様書の章や既定 BREX を指す `dmRef` も `unresolvedCount` に入り、ほかに未解決が無くても `state` が `unresolved` になっていました。verify-mcp の `check_references`・`suggest_fixes` はこれらを別に扱っていたため、同じ応答の中で要約（`unresolvedCount: 467`）と詳細（`unresolvedCount: 0`）が食い違っていました。今後は `unresolvedCount` と `state` を仕様書への参照を除いて決め、その件数を新しい `specificationReferences`（1 件以上のときだけ付く）に返します。`verifyDataModule` の `references`（`ReferenceReport`）の中身は変わらず、仕様書への参照も `unresolved` に残ります。

### 追加

- 仕様書への `dmRef` かを判定する `isSpecificationReference` を公開しました。`suggestFixes` も同じ判定を使います。

## 0.15.0 (2026-11-18)

発行済みのデータモジュールを S1000D の版の決まりに沿って直すための操作を 3 つ足しました（設計は s1000d-stack の `docs/design/core-revision.md`、決定は DECISIONS の D-33）。

### 追加

- **作業中の版を始めます（`startRevision`）。** 発行済みの版（`inWork` が `00`）の XML から、`inWork` が `01` の XML を作ります。`issueNumber` はそのままで、`issueType` は入力の値（`changed`・`revised`・`status`。`001-00` から始めるときだけ `new` も選べます）にします。値は補いません。前の版の変更の印（3 つの属性、`changeInline` のタグ、`reasonForUpdate`）を消し、`changeType="delete"` の要素を取り除きます。取り除く要素の `id` を残る部分が指していれば、`id-referenced` で断ります。元の文字列の、書き換える範囲だけを書き換えます。`issueDate`・`qualityAssurance`・本文は変えません。DM では、作業中の版のファイル名（`fileName`）も返します。発行（`inWork` を `00` に戻し、`issueNumber` を上げる）は扱いません。
- **`editContent` に、変更の印を付ける指定（`options.marking`）を足しました。** 渡さなければ、これまでと同じ動きです。渡したときは次のとおりです。
  - insert は、足した要素に `changeType="add"` を付けます。
  - remove は、要素を取り除かずに `changeType="delete"` を付けて残します（`changes[].kept` が `true`）。この作業中の版で足した要素（`changeType="add"`）は、印を付けずに取り除きます。
  - move は、同じ親の中だけを受け付け、親に `changeType="modify"` を付けます。親が変わる移動は `move-across-parents`、印の属性を持てない親（`description`・`procedure` など）の中の移動は `parent-not-markable` で断ります。
  - `add`・`delete` の印を持つ要素の中への編集には、印を付けません。
  - 印を 1 つでも付けたときは、`dmStatus` の中の XSD が決める位置（`productSafety`・`remarks` の前）に `reasonForUpdate` を 1 つ足し、付けた印はすべてそれを指します。`id` を省略すると、文書に無い値（`rfu-0001` の形）を作ります。結果の `reasonForUpdate`（`added` が `true`）と `changes[].mark` に、足した理由と付けた印を返します。
  - 同じ理由による 2 回目からの編集では、`marking.reason` の代わりに `marking.reasonRefId` に、識別・状態部に既にある `reasonForUpdate` の `id` を渡します。印はその `reasonForUpdate` を指し、識別・状態部は変えません（結果の `reasonForUpdate.added` は `false`）。同じ理由の変更が同じ `reasonForUpdate` を指す、という決まり（Chap 3.9.5.2.1.1 Para 2.1.3）に沿うための入口です。`reason` と `reasonRefId` は、どちらか一方だけを渡します。`id` が識別・状態部の `reasonForUpdate` に無ければ `marking-input-error`、その `reasonForUpdate` が `urt01` なら `editorial-reason` で断ります。
  - 発行済みの版は、`allowReleasedIssue` があっても断ります。`issueType` が `changed`・`status`・`rinstate-changed`・`rinstate-status` でない版は `issue-type-not-markable`、`updateReasonType` が `urt01`（編集上の変更）のときは `editorial-reason` で断ります。`updateReasonType` と `changeMark` は必須です。
  - 印を付けて残す要素の前後には、同じ呼び出しで節点を足せます（置き換えは、remove と、その隣への insert で書きます）。
- **識別・状態部に、更新の理由だけを足します（`addReasonForUpdate`）。** `dmStatus` の中の XSD が決める位置（`productSafety`・`remarks` の前）に `reasonForUpdate` を 1 つ足します。本文には触らず、変更の印も付けません。変更の印を付けない変更の理由を書くための入口です。編集上の変更（`urt01`。この理由に結び付く変更の印があってはなりません）と、`issueType` が `revised`・`status` の版（変更の印を持てませんが、既定 BREX の BREX-S1-00038 は `reasonForUpdate` を求めます）で使います。`text` と `updateReasonType` は必須で、`id` を省略すると文書に無い値を作ります。発行済みの版は `released-issue` で断ります。ここで足した理由を、後の編集の印から指すときは、`editContent` の `marking.reasonRefId` に `id` を渡します。
- **開始タグの中の属性の範囲を求める関数を足しました**（`scanAttributes`・`setAttributeSplice`・`removeAttributeSplice`・`attributeInsertPosition`・`escapeAttributeValue`）。属性 1 つを書き換える・足す・取り除く操作を、元の文字列の範囲として返します。

### 扱っていないもの

- 文の一部の変更（`changeInline` を付ける編集）、表・図への変更の印、DM の削除と復帰は扱いません。
- `issueType` を `revised`・`status` にして作業中の版を始めると、前の版の `reasonForUpdate` が無くなるので、既定 BREX の BREX-S1-00038 が求める `reasonForUpdate` が 1 つも無い状態になります（`notes` で知らせます）。`startRevision` は理由を受け取らないので、続けて `addReasonForUpdate` を呼びます。

### テスト

- 自作の DM のテストを 16 件足しました（`src/revision/revision.test.ts`）。
- 配布物を使うテストを 3 件足しました（`src/revision/revision.spec.test.ts`）。Bike Samples の DMC 106 件のうち、`issueType` が `deleted` の 3 件を除く 103 件で作業中の版を始め、取り除いた `reasonForUpdate` は 120 個、印の属性を取り除いた要素は 14 個でした。103 件とも、XSD のエラーと、版と印に関わる既定 BREX のルール（BREX-S1-00030・00032・00033・00036・00038）の違反は増えませんでした（`issueType` は `changed`）。手順 DM では、印を付けて手順を足す・取り除く編集の後も同じでした。

## 0.14.0 (2026-11-17)

更新の理由（`reasonForUpdate`）と変更の印（`changeType`・`changeMark`・`reasonForUpdateRefIds`）を読むようにしました。これまでは、どちらも読み取りの結果に無く、無いことの知らせもありませんでした（s1000d-stack の DECISIONS D-31「読む側は落とさない」、D-33 の「先に要る作業」）。あわせて、手順の `text` にまとめた段落の場所を返します（D-32）。次の版は 0.14.0 です（読み取りの結果に項目が増えます。これまでの項目は変わりません）。

### 追加（読み取りの結果に項目が増えます）

- **識別・状態部の更新の理由を読みます。** `IdentAndStatus.reasonForUpdates` は、`dmStatus/reasonForUpdate` を並びの順に返します。1 件は、`id`・`updateReasonType`・`updateHighlight`・`applicRefId`（書かれた値のまま）、そのほかの属性（`attrs`。`controlAuthorityRefs` など）、子の `simplePara`・`simpleRefPara` の文（`paragraphs`）です。段落の中の DM への参照は `[→ DMC]` の形で文に埋め込みます。`reasonForUpdate` が 1 つも無ければ、項目そのものがありません。`updateReasonType` の値（`urt01` など）の意味は付けません。
- **節点と参照に、要素自身の変更の印を返します。** `ContentNode.change` と `ContentRef.change` は、`changeType`・`changeMark`（書かれた値のまま）と `reasonForUpdateRefIds`（空白で分けた配列）です。3 つの属性がどれも書かれていない要素には付きません。品目・故障の報告などの節点の `attrs` には、この 3 つの属性を入れなくなりました（`change` に入ります）。
- **変更の印を持つ要素の一覧（`DataModuleContent.changeMarks`）を返します。** 3 つの属性のどれかを持つ要素と `changeInline` を、文書の順にすべて返します。1 件は、要素名（`element`）、場所（`path`・`line`・`column`）、3 つの属性です。節点にならない要素（`title`、表の `row`、手順の `text` にまとめた `para`、行内の `changeInline`、識別・状態部の要素）と、本文を構造化して読まない種類の DM（`structured` が false。`wrngdata` など）の要素も入ります。1 つも無ければ空の配列です。`changeInline` の中の文は、これまでどおり節点の `text` に入ります。
- **手順の節点に、`text` にまとめた段落ごとの場所（`textLocations`）を返します。** 手順（`kind: "step"`）は、直下の子を持たない段落をすべて `text` にまとめるので、その段落には節点も `location` もありませんでした。`textLocations` は、まとめた段落ごとの `NodeLocation` を並びの順に持ちます。`editContent` の `remove`・`move` の場所（`at`）に使えます。まとめた段落が無い手順には付きません。リストの項目（`listItem`）は、段落が 1 つのときにその段落を `text` にまとめますが、`textLocations` は付けません（項目そのものを対象にします）。

### 読んでいないもの

- パブリケーションモジュールの `pmStatus/reasonForUpdate` は読んでいません（`IdentAndStatus` はデータモジュールの識別・状態部だけを読みます）。PM の中の変更の印は、`readContent` の `changeMarks` に入ります。

### テスト

- 自作の DM のテストを 5 件足しました（印を節点・参照・節点にならない要素に書いた手順 DM、本文を構造化して読まない種類の DM、更新の理由 3 件）。
- 配布物を使うテストを 3 件足しました（`src/content/change.spec.test.ts`）。Bike Samples の DMC 106 件で、元の文字列を正規表現で数えた数と比べます。`reasonForUpdate` は 97 件に 124 個、変更の印の属性を持つ要素は 3 件に 14 個（`wire` 10・`electricalEquip` 2・`graphic` 2。12 個は本文を構造化して読まない `wrngdata` の DM）、まとめた段落が 2 つ以上の手順は 7 件に 11 個で、その 11 個すべてで、`textLocations` の場所の `para` を取り除く編集と移す編集が適用されます。

## 0.13.0 (2026-11-17)

### 追加

- **既にあるデータモジュールの構造を変える編集（`editContent`）を足しました。** 節点を足す（`insert`）・取り除く（`remove`）・移す（`move`）の 3 つの操作です。設計は s1000d-stack の docs/design/core-structural-edit.md にあります。
  - 場所は、編集の前の文書の `location.path`（`readContent` が返すもの）で指します。複数の編集を渡すときも、すべて編集の前の場所で書きます。
  - 1 つでも断る理由があれば、1 つも適用しません。断った編集ごとに、理由（`refusals[].reason`）と場所を返します。
  - **元の文字列の、編集した範囲だけを書き換えます。** 触っていない部分は 1 文字も変わりません。移した要素の中身も変わりません。`applyFix`・`applySegments` は文書要素の全体を直列化し直すので、開始タグの属性の改行などが変わります（Bike Samples の DMC・PMC 110 件では、何も変えなくても 91,215 行のうち 26,258 行が変わります）。`editContent` はこの方法を使いません。
  - 文字列を書き換えた結果を読み直し、DOM で同じ操作をした結果と比べます。合わなければ `internal-mismatch` で断ります。
  - 対象の要素は `proceduralStep`・`para`・`warning`・`caution`・`note`・`listItem` です（`EDITABLE_ELEMENTS`）。足す節点は `DraftNode`（`step`・`para`・`admonition`・`listItem`）で渡し、手順 DM と説明 DM に足せます。
  - 取り除く節点（子孫を含む）の `id` を、残る部分の属性（`internalRefId`・`applicRefId`・`warningRefs` など）が指しているときは `id-referenced` で断り、指している要素の場所を返します。足す節点の `id` が文書に既にあるときは `id-duplicate` です。
  - **版（`issueInfo`）も変更の印（`changeType`・`changeMark`・`reasonForUpdate`）も変えません。** 発行済みの版（`issueInfo/@inWork` が `00`）は `released-issue` で断ります。`allowReleasedIssue: true` を渡すと適用し、`notes` にそのことを書きます。
  - 親がその位置にその要素を取れるか（XSD の内容モデルの順序）は確かめません。`options.xsd`（`XsdIndex`）を渡すと、親がその名前の子を取れるかだけを確かめます（`not-allowed-here`）。順序の誤りは、適用の後の XSD の検証で見つかります。
- **要素が元の文字列の中で占める範囲を求める関数（`scanElementRanges`・`rangeOfElement`・`rangesMatchDocument`）を足しました。** コメント・CDATA・処理命令と、属性の値の中の `>` を読み飛ばします。DOM の要素との対応は、文書要素から数えた子要素の番号で取ります。

### テスト

- `editContent` と要素の範囲のテストを 17 件足しました。配布物を使うテストを 4 件足しました（手順 DM 39 件のすべてで、最初の手順の後ろに手順を足せて、足した 3 行のほかは元の文字列と同じであること、Bike Samples の 110 件すべてで範囲が DOM と対応すること、対象の要素を取り除く編集が文字列と DOM で同じ結果になること、手順が 2 つ以上ある手順 DM 39 件で、最後の手順を 1 つ前の要素の前に移して戻すと行の集まりが元と同じになること。39 件のうち 37 件は元の文字列と同じになり、残りの 2 件は 2 つの要素の間にコメントがあって、コメントの位置だけが入れ替わります）。

## 0.12.0 (2026-11-17)

Bike Samples の本文で、あることを知らせるだけだった残りの要素を読むようにしました。本文を構造化して読む 59 件のテキスト節点 1,587 個のうち、読み取りの結果に無いものは 13 個から 0 個になりました（s1000d-stack の DECISIONS D-31「読む側は落とさない」、docs/notes/tm-eval-progress.md）。あわせて、条件付きで禁止する BREX ルールの修正候補を直しました。次の版は 0.12.0 です（読み取りの結果と、修正候補が変わります）。

### 変更（読み取りの結果が変わります）

- **品目の危険性（`hazards`）を読みます。** 品目（`equipment`・`supply`・`spare`）の節点の `children` に、入れ子の品目の後ろに入ります。`hazard` は `kind: "list"`・`element: "hazard"` の節点で、`refs` が記号の図（`symbol`）、`attrs.hazardousClass` が区分の値（`hazardousClassValue`）を空白で区切ったもの、子の `listItem`（`element: "safetyInformation"`）が安全の情報の文です。`hazardRef` は `kind: "para"`・`element: "hazardRef"` の節点で、`attrs.hazardIdentNumber` と参照を持ちます。値は解釈しません。
- **品目のほかの識別子を読みます。** `toolRef`・`supplyRef`・`supplyRqmtRef`・`materialSetRef`・`catalogSeqNumberRef`・`partRef`・`functionalItemRef` と、2 つ目からの `natoStockNumber` を、節点の `identifiers`（`ContentIdentifier` の配列）に返します。1 件は、要素名（`element`）、書かれている属性すべて（`attrs`）、`name`・`shortName` の文、参照（`refs`）です。これまでどおり `attrs.otherIdentifiers` に要素名の並びも入ります。これらを `notReadElements` に数えなくなりました。
- **品目の備考の脚注を読みます。** `footnoteRemarks` の文は `remarks` と同じく節点の `text` に入り、`attrs.remarksElement` が `"footnoteRemarks"` になります。`footnoteRef` は `refs` に `kind: "internalRef"`・`note: "footnoteRef"` で入ります。グループの直下の `footnote` は、その種類の品目の後ろに `kind: "para"`・`element: "footnote"` の節点として返します（`attrs.footnoteMark`）。
- **作業の場所・所要時間・間隔（`productionMaintData`）を読みます。** `requirements` の子の、`kind: "para"`・`element: "productionMaintData"` の節点です。`attrs` に `taskDuration` の属性（`taskDuration.unitOfMeasure`・`taskDuration.procedureDuration` など）、子に `thresholdInterval`（`text` が値）と `workAreaLocationGroup` が入ります。`workAreaLocationGroup` の子は `zoneRef`・`accessPointRef`（`title` が `name`、`attrs` が属性）と `workLocation`（`text` が文、子が `workArea`・`productItem` など）です。これまでは `kind: "unknown"`・`attrs.notRead` の節点 1 つでした。
- **プロセス DM の変数の宣言・代入・検査を読みます。** `variableDeclarations` は `kind: "list"` の節点で、子の `listItem`（`element: "variable"`）の `attrs` に属性と、初期値があれば `initialValue` が入ります。`variablePreSet`・`variablePostSet`・`assertion` は `kind: "para"` の節点で、`attrs.variableName` と `attrs.expression` を持ちます。メニューの選択肢（`menuChoice`）の `assertion` は、その `listItem` の子です。`validate` は `attrs.errorMessage` と `attrs.expression` を持ちます。式は評価せず、書かれた値と演算の名前を並べた文にします（例: `(age greaterThanOrEqual 4) and (age lessThanOrEqual 100)`、`names add name`、`"amateur"`）。この書き方で表せない式は、`notReadElements` に `expression` と数えます。代入先が `globalPropertyRef` のときは `globalPropertyRef` と数えます。
- **図の改訂の理由（`graphic/reasonForAmendment`）を読みます。** 図への参照（`ContentRef`）の `reasonForAmendment` に文が入ります。
- **`dmIf` の条件の式を `attrs.expression` に読みます。** 式は評価せず、変数の宣言・代入・検査と同じ書き方の文にします（例: `not(level equal "experienced")`）。`question` は、これまでどおり人が書いた文（`expression/@humanReadableForm`）だけです。`humanReadableForm` がある式や、変数 1 つだけの式（`attrs.variableName`）でも、`attrs.expression` が入ります。これまでは、`humanReadableForm` が無く変数 1 つでもない式は、`kind: "unknown"` の子として返していました。文にできない式は、これまでどおり `unknown` の子です。
- **繰り返し（`dmLoop`）を節点として返します。** `kind: "sequence"`・`element: "dmLoop"` の節点で、条件の式が `attrs.expression`（`humanReadableForm` があれば `attrs.humanReadableForm`）、子が前の代入（`variablePreSet`）・繰り返す `dmSeq`・後ろの代入（`assertion`）です。これまでは節点を作らずに子だけを返していたので、条件の式が外側の節点の `unknown` の子になっていました。プロセス DM の読み取りの結果は、`dmLoop` のところで階層が 1 段増えます。
- **式の中の適用性の条件（`assert`）を文にします。** `assert(識別子 種類 "値")` の形です（例: `assert(tourFinished condition "False")`）。属性が無く文だけの `assert` は `assert("文")` です。これまでは、`assert` を含む式を `notReadElements` に `expression` と数えていました。式の中の `globalPropertyRef` は、まだ文にできません。
- **故障の報告（`faultReporting`）を、節点として読みます。** これまでは、ほとんどの要素を `kind: "unknown"` の節点で返していました。新しい `kind` は足さず、`element` で元の要素を区別します（形は Issue 7 の `fault.xsd` と Bike Samples の 4 件から決めました）。
  - 不具合 1 件（`isolatedFault`・`detectedFault`・`observedFault`・`correlatedFault`）は `kind: "section"` の節点で、`id` と `attrs.faultCode`・`attrs.faultType` を持ちます。**これまで `detectedFault`・`isolatedFault`・`correlatedFault` は節点を作らずに子だけを返していたので、`id` と `faultCode` が読み取りの結果にありませんでした。** fault の読み取りの結果は、ここで階層が 1 段増えます。`…Alts` の容れ物は、中身をそのまま辿ります。
  - `detectionInfo`・`contextAndIsolationInfo`・`isolationInfo`・`basicCorrelatedFaults`・`diagnosticProcess` と、`lruItem`・`detectedLruItem`・`locateAndRepairLruItem`・`sruItem`・`detectedSruItem`・`locateAndRepairSruItem` は `section` で、書かれている属性（`detectionType`・`faultProbability` など）が `attrs` に入ります。
  - `lru`・`sru` は `kind: "para"` の節点で、`title` が名前です。識別子は品目（`equipment` など）と同じ項目に入ります（`partNumber`・`manufacturerCode`・`natoStockNumber`・`identifiers`、`attrs.shortName`）。2 つ目からの `identNumber`・`partAndSerialNumber` と `serialNumber` は読まず、`notReadElements` に数えます。
  - `bitMessage`・`warningMalfunction`・`assocWarningMalfunction` は `section` で、`attrs.faultCode` が `fault/@faultCode`、`refs` が `dmRef` です。中の `faultDescr` の `attrs.faultCode` はこれまでどおりです。
  - `faultIsolationTest` は `section` で、`title` が `testDescr/testName`、`attrs` が `testType`・`testCode`、子が `testParameters`（`para`。`attrs` が `from`・`to`・`unitOfMeasure`）と `testProcedure` です。
  - `faultContext`・`diagnosticsReason` は `para`（`text` が文）、`repair`・`testProcedure`・`faultIsolationRef` は `para`（`refs` が参照、`text` に `[→ …]`）です。`remarks` は `para` で、文が 1 つなら `text`、複数なら子の `para` です。
  - `faultDescr` の `detailedFaultDescr` の子（`systemName`・`faultMessageBody` など）は、`faultDescr` の子の `para`（`element` が元の要素名）です。
- **回路遮断器の一覧（`circuitBreakerDescrGroup`）を読みます。** グループとサブグループは `kind: "list"`（`attrs` に `circuitBreakerAction` など）、遮断器 1 つ（`circuitBreakerDescr`）は `listItem` で、`title` が名前、`text` が場所（`circuitBreakerLocation`）、`attrs` が `circuitBreakerRef` の属性、`identifiers` が `circuitBreakerRef` と `accessPointRef` です。手順の中のものは手順の子、条件（`reqCondCircuitBreaker`）の中のものはその条件の `para` の子です。条件の `attrs.notRead` と、`notReadElements` の `circuitBreakerDescrGroup` は無くなりました。
- **`userEntry` の入力先の変数（`variableRef`）を、`unknown` に数えなくなりました。** 変数名はこれまでどおり `dialog` の節点の `attrs.variableName` に入ります。これまでは同じ `variableRef` が、子の `kind: "unknown"` の節点と `unknownElements` にも現れていました。

### 修正

- **条件付きで禁止する BREX ルールの修正候補を、条件を成り立たなくする変更にしました。** objectPath に述語がある禁止ルール（既定 BREX の禁止ルール 160 件のうち 158 件）に対して、`suggestFixes` は「この要素を取り除く」を `exact` で返していました。BREX-S1-00030 では `identAndStatusSection` を、BREX-S1-00038 では文書要素を取り除く候補になり、選べませんでした。`exact` の候補は writer が自動で適用するので、危険でもありました。
  - objectPath に書いてある属性の比較（`@a = "v"`・`@a != "v"`）と、要素が無いこと（`not(child::e)`）を拾い、文書を 1 か所だけ変えて objectPath を評価し直します。その要素が選ばれなくなる変更だけを候補にします。属性の値は、XSD が列挙していればその中から試します。
  - 候補の `target` は、違反の場所から見た道です（例: `identAndStatusSection/dmStatus/@issueType`、足す要素の親 `identAndStatusSection/dmStatus`）。`applyFix` がこの形の `replace` と `add` を適用します。足した要素は空です（中身は人が書きます）。
  - 対象そのものの識別（`dmAddress` などの下のコード・`issueNumber`・`inWork`）を変える候補は出しません。
  - 条件付きのルールでは、確からしさは `several` か `none` です。候補を決められなければ候補なし（`none`）で、取り除く候補は出しません。述語の無い objectPath は、これまでどおり「取り除く」を `exact` で返します。
  - この候補を作るために、`suggestFixes` は `options.xml` と XSD の定義を BREX の候補にも使います。`suggestBrexFixes` の選択項目に `document`・`engine`・`xsd` を足しました。
- **属性が無いこと（`not(@a)`・`not(attribute::a)`）が条件の BREX ルールに、候補と注記を返します。** これまでは、足す値を決められないので候補なしでした。
  - その属性が無い要素に属性を足して objectPath を評価し直します。1 か所に足すだけで違反が消え、足す値の出どころがあるときだけ、`add` の候補を返します（`target` は `道/@属性名`。違反の要素そのものなら `@属性名`）。値の出どころは、XSD が列挙している値と、`applicRefId` のときの文書の中の `applic` の `id` です。確からしさは `several` です（どの値を付けるかは内容の判断なので、`exact` にしません）。
  - 属性が無い場所が複数あって 1 か所では違反が消えないとき、値の出どころが無いときは、候補なし（`none`）のままです。`note` に、属性が無い場所の数と最初の 3 つの道、使える値を書きます。Bike Samples の BREX-S1-00121（目次の `dmRef` 82 個すべてに `applicRefId` が無い）は、この形になります。
  - `applyFix` は、`target` が `道/@属性名` の `add` を適用します。
- **`applyFix`・`applyFixes` が `candidate-not-offered` で断るときに、食い違った項目を `notes` に書きます。** 場所が同じ提案の候補のうち、`action` と値は合うのに `target`・`position` だけが違うものがあれば、その候補の `target` を知らせます（例: `The selection has target (none), but the candidate offered at … with the same action and value has target "identAndStatusSection/dmStatus/@issueType".`）。その場所に提案が無いとき、その `action` の候補が無いとき、値が合う候補が無いときも、それぞれ文にします。照合の厳しさは変わりません（`target` を省いた選択は、これまでどおり適用しません）。

### テスト

- 読み取りのテストを 3 件足し、4 件を書き直しました。条件付きのルールの候補のテストを 7 件足しました（299 件。配布物を使う 39 件はスキップ）。
- 配布物を使うテスト（`src/content/coverage.spec.test.ts`）の上限を、読み取りの結果に無いテキスト節点 13 個 → 0 個、1 つも落とさずに読めた DM 55 件 → 59 件に変えました。`preliminaryRqmts` の往復の数（失われる要素・属性 602 個、26 件）は変わりません。
- 配布物を使うテスト（`src/spec.test.ts`）の実測値を更新しました（プロセス DM の `sequence` 4 → 5）。Bike Samples の本文を構造化して読む DM のどれにも、知らない要素（`kind: "unknown"`）が無いことを確かめます。

## 0.11.0 (2026-11-16)

Bike Samples の本文のうち、読み取りの結果に入っていなかった文を読むようにしました（s1000d-stack の DECISIONS D-31「読む側は落とさない」、docs/notes/tm-eval-progress.md）。読み取りの結果に無いテキスト節点は 66 個から 13 個になり、残りの 13 個はどれも `notReadElements` で知らせている要素の中にあります。次の版は 0.11.0 です（読み取りの結果が変わります）。

### 変更（読み取りの結果が変わります）

- **不具合の説明（`faultDescr`）を読みます。** `kind: "para"`・`element: "faultDescr"` の節点で、`text` が `descr` の文です。同じ親に `fault` があれば、`attrs.faultCode` にその `faultCode` を入れます（値は解釈しません）。これまでは何も返していませんでした。
- **メニューの選択肢（`menuChoice`）の文を読みます。** `listItem` の節点の `text` に、`prompt` の文が入ります。これまでは空の `listItem` でした。
- **利用者への知らせ（`message`）を読みます。** 中の `prompt` を 1 つずつ、`kind: "para"`・`element: "prompt"` の節点として返します。
- **図の凡例（`figure/legend`）を読みます。** `figure` の節点の `children` に、凡例の定義リストなどが入ります。
- **定義リストの見出し（`definitionListHeader`）を読みます。** `list` の節点の `attrs.termTitle`・`attrs.definitionTitle` に入ります。
- **折り込み（`foldout`）を容れ物として辿ります。** 中の `figure`・`table` が、題名と `id` を持つ節点として返ります。これまでは `element: "foldout"` の `figure` 1 つになり、中の図の題名が落ちていました。
- **外部の文書の版と発行日を読みます。** `externalPubRef` の参照（`ContentRef`）に `externalPubIssue`（`externalPubIssueInfo/externalPubIssue` の文）と `externalPubIssueDate`（`externalPubRefAddressItems/externalPubIssueDate` の文）を足しました。読めたときは、`notReadElements` に `externalPubIssueInfo`・`externalPubRefAddressItems` を入れません。
- **入れ子の品目（`embeddedSupportEquipDescr`・`embeddedSupplyDescr`・`embeddedSpareDescr`）を読みます。** 親の品目の `children` に、同じ種類（`equipment`・`supply`・`spare`）の節点として入ります。これまでは `attrs.notRead` と `notReadElements` で知らせるだけでした。下書き（`DraftNode`）の品目は子を受け取らないので、書く側は変わりません。

### 追加

- プロセス DM の変数の宣言・代入・検査（`variableDeclarations`・`variablePreSet`・`variablePostSet`・`validate`・`assertion`）と、図の改訂の理由（`graphic/reasonForAmendment`）を、`notReadElements` に数えるようにしました。中身はこれまでどおり読みませんが、あることを知らせます。

### テスト

- 上の 8 つを確かめるテストを 4 件足しました（289 件。配布物を使う 39 件はスキップ）。
- 配布物を使うテスト（`src/content/coverage.spec.test.ts`）の上限を、読み取りの結果に無いテキスト節点 66 個 → 13 個、1 つも落とさずに読めた DM 39 件 → 55 件に変えました。そのうち reader が知らせていないもの（`lostSilent`）が 0 個であることも確かめます。本文の先頭の適用性の文（`referencedApplicGroup`）は `readApplicStatements` が読むので、その結果も含めて数えます。

## 0.10.0 (2026-11-15)

実在の技術マニュアルの消耗品の一覧が、品目を部品番号ではなく NATO 物品番号（NSN）で示していたので、品目の識別子として `natoStockNumber` を読み書きできるようにしました（s1000d-stack の docs/notes/tm-eval-progress.md）。次の版は 0.10.0 です（下書きと読み取りの節点に項目を足し、読み取りの結果が変わります）。

### 追加

- 下書き（`DraftNode`）の `equipment`・`supply`・`spare` に `natoStockNumber`（任意）を足しました（JSON Schema も同じ）。数字 13 桁で、`6850-00-181-7933` のように 4-2-3-4 桁をハイフンで区切って書けます。
  - `natoStockNumber` 要素の 3 つの属性（`@natoSupplyClass` 4 桁、`@natoCodificationBureau` 2 桁、`@natoItemIdentNumberCore` 7 桁）に分けて書きます。属性の型は `xs:int` ですが、仕様書の例（`natoCodificationBureau="00"`）と同じく、0 で始まる桁をそのまま書きます。`fullNatoStockNumber` は書きません。
  - 13 桁の数字でなければ `DraftInputError`（`…/natoStockNumber`）です。
  - `manufacturerCode` もあるときは、`natoStockNumber`、`identNumber` の順に両方を書きます。
- 読み取りの節点（`ContentNode`）の `equipment`・`supply`・`spare` に `natoStockNumber` を足しました。3 つの属性があれば、書かれた値を `6850-00-181-7933` の形につなぎます（7 桁の番号は 3-4 桁に分けます。7 桁でなければそのまま）。属性が無ければ `fullNatoStockNumber`、それも無ければ要素の文を返します。属性と `fullNatoStockNumber` の両方があるときは、後者を `attrs.fullNatoStockNumber` に返します。
- `requirements` の要約の文（`text`）の品目に、`NSN 6850-00-181-7933` を入れます。

### 変更

- 品目に要る識別子が、「`manufacturerCode`」から「`natoStockNumber` か `manufacturerCode` のどちらか 1 つ以上」になりました。どちらも無い品目は、これまでどおり `DraftInputError`（`…/manufacturerCode`）です。`partNumber` を書くときは、`natoStockNumber` があっても `manufacturerCode` が要ります（`identNumber` に必須のため）。
- `natoStockNumber` を持つ品目を読んだとき、`attrs.otherIdentifiers` と `notReadElements` に `natoStockNumber` を入れなくなりました（中身を読むようになったため）。同じ品目の 2 つ目からの `natoStockNumber` と、`natoStockNumber` の子の `refs` は読んでいないので、`notReadElements` に数えます。

### テスト

- 書いた `natoStockNumber` を読み直して同じ番号が返ること、読み取りの 6 つの形（属性、属性と文字列、文字列だけ、要素の文、欠けた番号、2 つと参照）を確かめるテストを足しました（285 件。配布物を使う 39 件はスキップ）。

## 0.9.1 (2026-11-15)

実在の技術マニュアルを変換した DM を読み直して見つかった、読み取りの抜けを直しました。読む側は内容を落とさない、という方針（s1000d-stack の DECISIONS D-31）に反していました。

### 修正（`readContent` の結果が変わります）

- **段落の中のリストなどを読みます。** `para`（`notePara`・`warningAndCautionPara`・`simplePara` などを含む）の中にあるブロック要素（`randomList`・`sequentialList`・`definitionList`・`attentionRandomList`・表・図・注意書き）を、その段落の節点の `children` として返します。これまでは文（`text`）に入れず、子としても読まず、`unknownElements` にも `notReadElements` にも数えていませんでした。S1000D ではリストを `para` の中に書くのが普通で、`buildContent` もそう書くので、core で作った DM の箇条書きと用語集が、読むと空の段落になっていました。
- **プロセス DM の `dmNode` が指す DM を返します。** `dmNode` の直下の `dmRef`・`pmRef`・`externalPubRef` を、その節点（`kind: "section"`）の `refs` に入れます。これまでは題名だけを返していました。

節点の数（`countNodes`、outline の `size`）が増えます。型と下書きの形は変えていません。

### テスト

- 本文のテキスト節点が読み取りの結果に残っているかを数えるテストを足しました（`src/content/coverage.spec.test.ts`。配布物を使うので `S1000D_SPEC_TESTS=1` のときだけ動きます）。Bike Samples の 59 件・1,587 個のうち、読み取りの結果に無いテキスト節点は 193 個 → 66 個、1 つも落とさずに読めた DM は 28 件 → 39 件です。残りは、プロセス DM の `displayText`、故障の `faultDescr`、品目の `partNumber` などです。

## 0.9.0 (2026-11-15)

実在の技術マニュアルを使った確認で見つかった、プロセス DM の読み取りの不足を直しました（s1000d-stack の docs/notes/tm-eval-requests.md の RD-1）。既存の API は変えていません（下書きと読み取りの節点に、種類と任意の項目を足しました）。

### 追加

- 下書き（`DraftNode`）の `requirements`（手順・故障探求の本体より前のもの）が、子に `admonition` を受け取ります（docs/notes/tm-eval-requests.md の W-1 のうち、安全の要件の分）。作業全体にかかる警告・注意・備考として、`preliminaryRqmts/reqSafety/safetyRqmts` の `warning` / `caution` / `note` に書きます。これまでは安全の要件を渡す方法が無く、`reqSafety` は必ず `noSafety` でした。
  - XSD の並びに合わせ、入力の位置にかかわらず警告 → 注意 → 備考の順に書きます（並べ替えたときは `notes` に書きます）。
  - 本体より後ろの `requirements`（`closeRqmts`）に `admonition` を置くと `DraftInputError` です（`closeRqmts` に安全の要件の場所が無いため）。
- 下書きの `requirements`（同上）が、人員・参照する文書・品目も受け取ります（W-1 の残り）。節点の種類 `person`・`document`・`equipment`・`supply`・`spare` と、項目 `count`・`quantity`・`unit`・`partNumber`・`manufacturerCode` を足しました（JSON Schema も同じ）。
  - `person` → `reqPersons` の `personnel`（`count` が `@numRequired`）または `person`（`man` があるとき）。`text` が `trade`。
  - `document` → `reqTechInfoGroup/reqTechInfo`。`refs` に `dmRef` か `pmRef` が 1 つあればその参照、無ければ `title`（題名）と `text`（番号）から `externalPubRef`。
  - `equipment`・`supply`・`spare` → `supportEquipDescr`・`supplyDescr`・`spareDescr`（`title` が `name`、`manufacturerCode` と `partNumber` が `identNumber`、`quantity` と `unit` が `reqQuantity`、`text` が `remarks`）。XSD は品目に識別子と `reqQuantity` を要求します。値を補うことはしないので、`manufacturerCode` か `quantity` が無い品目は `DraftInputError` です。
  - 入力に無い必須の区分（支援機材・消耗品・予備品・安全）は、これまでどおり「なし」の要素で埋め、どれを埋めたかを `notes` に書きます。
- `readContent` は、`preliminaryRqmts` の人員・文書・品目・安全の要件を、`requirements` の子の節点として返します（種類と項目は下書きと同じ。`ContentNode` に `count`・`quantity`・`unit`・`partNumber`・`manufacturerCode` を足しました）。`requirements` の `text`（1 つの文にした要約）はこれまでどおりです。
- `readContent` は、共通の警告・注意への参照（`@warningRefs` / `@cautionRefs`）を読みます。これまでは読んでおらず、`safetyRqmts` が参照だけを持つ DM では、`requirements` の要約に安全の要件が何も出ませんでした（`safety: none` も出ない）。手順（`proceduralStep` など）の参照も同じでした。
  - 参照先が同じ DM の `warningsAndCautions` の `warning` / `caution` なら本文を、`warningsAndCautionsRef` の `warningRef` / `cautionRef` なら別の DM への参照（`refs`）と識別番号（`attrs.identNumber`）を、`admonition` の節点として返します。どの節点にも `attrs.referencedId` を付けます。
  - 見つからない id は、`attrs.unresolved` を付けた `admonition` として返します（黙って落としません）。
  - `requirements` の要約には「safety: warning ref w001 (参照先)」の形で入ります。
- `readContent` は、`preliminaryRqmts` / `closeRqmts` の条件を、`requirements` の子の `para` としても返します（`reqCondDm` などの参照は `refs` に入ります。これまでは要約の文にだけ入り、参照は落ちていました）。要約の「persons:」には `personnel`（`@numRequired`）も入ります。
- 配布物のテストに、Bike Samples の `preliminaryRqmts` を「読んで、書いて、失われる要素・属性を数える」テストを足しました（`src/content/requirements.spec.test.ts`）。41 件の DM の要素・属性 2,527 個のうち、最初の実測では 898 個が失われ、下の人員・文書・条件・参照の項目を足した後は 602 個です（何も失わずに往復できる DM は 3 件 → 26 件）。この数を上限として固定し、減らす方向にだけ動かします。
- 下書きと読み取りの `person` に、`man`（あれば `person` 要素、無ければ `personnel`）・`personCategoryCode`・`skillLevelCode`・`estimatedTime`・`estimatedTimeUnit` を足しました。中身の無い `personnel` も書けます。`man` と `count` は一緒に使えません（`person` 要素に人数の属性が無いため）。
- 下書きと読み取りの `document` に `reqTechInfoCategory` を足しました。
- 人員の適用性を `reqPersons/@applicRefId` として読み書きします。XSD では `personnel` / `person` に `applicRefId` が無く、`reqPersons` に付きます。読む側は `reqPersons` の値を人員の節点の `applicRefId` に写し、書く側は同じ `applicRefId` が続く人員を 1 つの `reqPersons` にまとめます。これまで、読む側はこの属性を返さず、書く側は `personnel` に `applicRefId` を書いていました（XSD に通らない XML になる誤りで、未公開のうちに直しました）。
- 参照（`dmRef` / `pmRef`）に、指す版（`issueInfo`）・言語（`language`）・参照自身の `applicRefId` を足しました。`dmRef` には、行き先の DM の中の場所（`fragment` = `@referredFragment`）と、題名の内訳（読む側は `techName`・`infoName`、書く側は `title`・`infoName`）も足しました。読む側（`ContentRef`）と書く側（`DraftRef`）の両方です。これまで、読む側は行き先と題名だけを返していました。
- `readContent` は、条件の区分（`reqCond/@reqCondCategory`）を `attrs.reqCondCategory` に読みます。参照の中の読んでいない要素（`behavior`、外部の文書の発行情報、`identExtension`）も `notReadElements` で知らせます。
- 下書きの条件（`requirements` の子の `para`）が、参照を 1 つ受け取ります。`dmRef` は `reqCondDm`、`pmRef` は `reqCondPm` として書きます（`closeRqmts` でも同じ）。
- `readContent` は、あることは分かっているが中身を読んでいない要素を知らせます。`DataModuleContent.notReadElements`（名前 → 数）と `notes` に入り、該当する節点には `attrs.notRead` が付きます。対象は `productionMaintData`、品目の `identNumber` 以外の識別子（`toolRef`・`partRef`・`supplyRef` など）、入れ子の品目（`embedded…Descr`）、`hazards`、脚注、回路遮断器の一覧です。品目の `shortName`・`@materialUsage`・`@supplyCategory` は `attrs` に読みます。配布物のテストで、Bike Samples の `preliminaryRqmts` に、読まずに黙って落としている要素と属性（構造として読む要素と、参照の中）が無いことを確かめます。

### 変更（数え方が変わります）

- `measureContent` / `outlineContent` の警告の数（`admonitions`）に、`reqSafety/safetyRqmts` の警告・注意・備考が入ります。これまでは要約の文にだけ入り、数に入っていませんでした。節点の数（`nodes`）と文字数（`chars`）にも、`requirements` の子の分が加わります。

### 修正

- `readContent` は、プロセス DM の `dmIf` の条件を読んでいませんでした。`expression` と `variableRef` が `unknown` の節点になり、条件の文が返りませんでした。
  - `dmIf` の節点（`kind: "if"`）の `question` に、`expression/@humanReadableForm` の文を入れます。書く側（`buildContent`）が `DraftNode.question` から作る属性と同じ場所です。
  - 式が変数 1 つを参照するだけのときは、`attrs.variableName` に変数名を入れます。式の中身（演算・値）は評価しません。
  - 条件を読めた `expression` は子の節点に残しません。文が無く、変数 1 つでもない式は、これまでどおり `unknown` として残します。

## 0.8.3 (2026-11-06)

XSD の修正候補の不足を直しました（[#1](https://github.com/shuji-bonji/s1000d-core/issues/1)）。既存の API は変えていません（型に任意の項目を足しただけです）。

### 修正

- 必須の要素が抜けると、libxml2 は次の要素の位置で `This element is not expected. Expected is one of ( … )` と報告します（`dmStatus` の `applic` が抜けると `brexDmRef` で報告される）。この違反から `suggestSchemaFixes` が作る候補は「その要素を取り除く」と「期待された要素に置き換える」だけで、正しい直し方の「前に足す」がありませんでした。
  - 違反の要素が親の中で許される要素（XSD の `allowedChildren` に入っている。XSD が無いときは判定せずに入っているとみなす）で、期待された要素の並びに入っていないとき、期待された要素ごとに `add` の候補（`target` は違反の要素、`value` は足す要素、`position: "before"`）を、置き換える候補より前に足します。`note` に「この要素の前にある要素が抜けている可能性がある」と、親が許す子要素の並びを書きます。`confidence` は従来どおり `several` です。
  - `FixCandidate.position`（`'before'`）を足しました。`applyFix` / `applyFixes` は、`position: "before"` の `add` を、場所の要素の直前に同じ字下げで兄弟として入れます。足した要素は空なので、中身が必須なら検証し直したときに別の違反として出ます（`notes` に書きます）。照合では `position` も一致を求めます。
  - Issue 7 の XSD で、`applic` を抜いた説明 DM に「`brexDmRef` の前に `applic` を足す」候補が付き、適用すると `brexDmRef` の位置の違反が消えることをテストに固定しました（`S1000D_SPEC_TESTS=1`）。

## 0.8.2 (2026-10-29)

hub の E2E テストで見つかった 2 点を直しました。既存の API は変えていません（関数を 1 つ足しただけです）。

### 追加

- `fingerprintDirs(dirs)`（`src/csdb-source.ts`）。フォルダー群の「指紋」を返します。`listCsdbObjects` と同じ範囲（再帰、`node_modules` と `.` で始まるフォルダーは除く、CSDB のファイル名のものだけ）を `readdirSync` と `statSync` だけでたどり、相対パス・大きさ・更新時刻（`mtimeMs`）から SHA-256 を作ります。ファイルの中身は読みません。動き続ける MCP サーバーが、索引を作ったときと今とでフォルダーの中身が変わったか（起動後に増えたファイルがあるか）を確かめて、索引を作り直すのに使います。

### 修正

- `verifyDataModule` は、BREX の工程を行っても照合した層が 0 件で、見つからなかった BREX も無いとき（`brexDmRef` が無く、`extraLayers` も無い）に `brex.state: "passed"` を返していました。何にも照合していないので、`not-run` と `reason`（"no brexDmRef in the document and no BREX layer was given"）にします。`brexDmRef` があるのに見つからないときは、これまでどおり `incomplete` です。`BrexState` の `not-run` の意味は「工程を省いた、または照合した層が 0 件」に広がります。

## 0.8.1 (2026-10-28)

BREX の工程と参照の工程の食い違いを直しました。既存の API は変えていません（型に任意の項目を足しただけです）。

### 修正

- CSDB のフォルダーを渡さず BREX の解決器だけを渡すと、BREX の工程は既定 BREX の層をたどって照合できる（`brex.state: passed`）のに、参照の工程は `brexDmRef` を `no-csdb` で未解決として数え、`suggestFixes` も「CSDB のフォルダーを渡せ」と返していました。CSDB を渡しても、既定 BREX は CSDB ではなく `S1000D_SPEC_DIR` にあるので `not-found` になっていました。
  - `ResolveOptions.knownObjects`（`KnownObject`: `kind: 'brex'`・`dmCode`・`issueInfo?`・`path?`）を足しました。`dmRef` が CSDB に無い（`no-csdb` か `not-found`）とき、同じ DMC がここにあれば解決済みにします。版の照合は CSDB と同じ（`issueInfo` 付きの参照で版が違えば `issueMismatch`）。`ResolvedReference.source`（`'csdb' | 'brex-chain'`）で、どこで見つかったかが分かります。
  - `verifyDataModule` は、BREX の工程でたどれた層（DMC と版）を `knownObjects` に渡します。BREX の工程を省いた（`brex` なし）ときは渡さないので、従来どおり未解決になります。たどれなかった層も未解決のままです。`VerificationStatus.references` の `unresolvedCount` はその分だけ減り、`checked` は変わりません（たどれた層を指す `brexDmRef` だけの文書は `state: resolved` になります）。
  - `suggestFixes` は、モデル識別コード `S1000D` の `dmRef`（仕様書の章への参照）を `no-csdb` より先に判定します。CSDB を渡していなくても「CSDB を渡せ」ではなく、仕様書への参照の注記を返します（`confidence: none`・候補なしは従来どおり）。BREX の層として解決した参照の版が違うときの置き換え提案は、`source: 'BREX chain'` と層の版を示します。

## 0.8.0 (2026-10-28)

段階 3（writer）のための「書く側」の機能です（docs/design/writer-mcp.md、D-27）。既存の API は変えていません。

### 追加

- データモジュールの組み立て（`src/write/`）。`buildDataModule(draft, allocation, options)` が、構造化された入力 `DraftDataModule`（識別情報と、reader の `ContentNode` と同じ語彙の `DraftNode` の木）から識別・状態部と内容部の XML を組み立てます。種類は descript / proced / process / fault / pm の 5 つ（`buildContent`）。`DraftInputError` は XML を組み立てる前の入力の形の検査で、XSD 検証の代わりではありません。proced / fault で必須の前提・事後条件（`preliminaryRqmts` / `closeRqmts`）は、入力に無い項目を `noConds` などで埋め、`qualityAssurance` は `unverified` にします。
- 採番（`src/write/allocate.ts`）。`allocateDmc` / `allocateIcn` / `allocatePmc` が `Allocation`（モデル識別コード・SNS・種類ごとの情報コード `infoCodeByKind`・CAGE）と台帳 `ledger` から番号を決めます。同じ `sourceId` には同じ DMC を返し、台帳は入力で受け取って返します（状態を持たない）。情報コードの既定はありません（D-27）。
- 入力の JSON Schema `schema/draft.schema.json`（`@shuji-bonji/s1000d-core/schema/draft.schema.json`）。型と `required` が一致することをテストで固定しています。
- 修正候補の適用（`src/fix/apply.ts`）。`applyFix` / `applyFixes` が `suggestFixes` の候補（`replace` / `remove` / `add` / `retarget`）を DOM で適用します。`verify` か `offered` で候補を計算し直して照合し、候補に無い選択は `candidate-not-offered` で適用しません（D-19）。`range` / `pattern` の値は `matchesRange` / `matchesPattern` で確かめます。`add` の位置は `XsdIndex` の子要素の順序で決めます。XML 宣言と DOCTYPE（ICN の `ENTITY` / `NOTATION` 宣言）は保ちます（開始タグの中の空白は 1 つに揃います）。
- 書き込める置き場所 `WritableCsdbSource`（`writeText` / `writeBytes`、`isWritableCsdbSource`、`CsdbWriteConflictError`）。`DirectoryCsdbSource`（最初のフォルダーに書く）と `MemoryCsdbSource` に実装しました。同期のままです。
- comment データモジュールの組み立て（`src/comment/`）。`buildComment` が `comment.xsd` の構造（`commentCode` の必須属性 5 つ、`commentAddressItems`、`commentStatus`、`commentContent/simplePara`）に沿って組み立てます。`commentType` / `commentPriorityCode` / `responseType` / `issueType` は列挙のまま解釈しません。`seqNumber` 省略時は CSDB の同じモデル・送り手・年の次の番号です。ファイル名 `COM-<MIC>-<送り手>-<年>-<連番>-<種類>_<言語>-<国>.XML` は配布物の見本 1 件からの推定で、`classifyCsdbFileName` が `comment` として拾います（`CsdbObjectKind` に `comment`）。
- 翻訳向けの文の抜き出しと差し戻し（`src/segments/`）。`extractSegments` が人の読む文（題名・段落・手順・警告・表のセル・図の題名）だけを `Segment[]`（`id`・`xpath`・`context`・`text`・`placeholders`）として返し、インライン要素は `{n}` のプレースホルダーにします。`applySegments` は `skeletonHash` で骨組みが同じことを確かめてから訳文を差し戻し、`language` だけ違う DM を返します（`SkeletonMismatchError`）。Bike Samples 106 件で往復しても元と同じ（空白を除く）で、XSD に適合したままです。
- BREX の連鎖を PM と comment でもたどるようにしました。`readBrexDmRefOf` が `dmStatus` / `pmStatus` / `commentStatus` の `brexDmRef` を読み、`checkAgainstBrexChain` と `verifyDataModule` がそれを使います。`VerificationStatus.target` と `BrexCheckReport.target` に任意の `pmCode` / `commentCode` を足しました。
- `readNonDmIdent` / `readPmCodeElement` / `readCommentCodeElement`、`src/xml/serialize.ts`（宣言と DOCTYPE を保つ直列化）。
- 自作の券売機の入力データ `src/__fixtures__/kenbaiki-drafts.ts`（U-03 の出発点）。

## 0.7.0 (2026-10-28)

### 追加

- 本文の概要と大きさ（`src/content/outline.ts`、段階 2.5 の作業 7、D-19）。`outlineContent` は本文の木から見出し・手順の番号・最初の 1 文（`firstSentence`）・警告の数だけを残した `OutlineNode[]` を返し、`measureContent` は部分木の大きさ `ContentSize`（節点数・文字数・種類ごとの数・警告の数）を返します。LLM が全文を読む前に当たりを付け、読む量の予算を立てるためのものです。残す種類は既定で section / step / requirements / sequence / if / dialog / entry で、`keep`・`maxDepth`・`maxSentenceLength` で変えられます。
- `ContentNode` に `securityClassification`（要素自身の `@securityClassification`。値は解釈しない）を足しました。概要の節点にも付きます。

## 0.6.0 (2026-10-28)

### 追加

- DML（データモジュールリスト）と DDN（納入票）の読み取りと、CSDB との照合（`src/dml/`、段階 2.5 の作業 5、D-19）。`readDml` / `readDdn` が識別・状態部と行（`dmlEntry` の `dmRef` / `pmRef` / `infoEntityRef` / `dmlRef` / `commentRef`、`deliveryListItem` の `dispatchFileName`）を読み、`reconcileDml` / `reconcileDdn` が `found` / `issue-mismatch` / `not-found` / `not-checked` と、CSDB にあるのに DML に載っていない DM・PM（`notListed`）を返します。`dmlType`・`dmlEntryType`・`issueType` は解釈しません。コードとファイル名の分解・組み立ては `parseDmlCode` / `parseDmlFileName` / `formatDmlCode` / `parseDdnCode` / `parseDdnFileName` / `formatDdnCode`。
- `CsdbObject` に `dml` / `ddn`（ファイル名から読めた DML・DDN のコードと発行情報）を足しました。
- `CsdbObjectKind` に `dme`（拡張 DMC のデータモジュール。ファイル名が `DME-` で始まる。Bike Samples に 2 件）を足しました。これまでは索引に入らず、DDN の照合で「無い」と出ていました。`dm` は付かないので `findDataModules` では見つかりません（`findByFileName` では見つかります）。
- `readIssueInfo` を `data-module.ts` から export しました（内部用）。

## 0.5.0 (2026-10-27)

### 追加

- `CsdbSource` インターフェース（`src/csdb-source.ts`、段階 2.5 の作業 3、D-19）。CSDB オブジェクトの「一覧」（`list()`）と「中身の取得」（`readText()`）をここに集め、フォルダー実装 `DirectoryCsdbSource` を既定にしたまま、データベースや API を持つ製品側が自分の実装を差し込めるようにしました。`CsdbIndex.fromSource(source)` で索引を作り、`index.read(object)` で中身を読みます。`CsdbIndex.fromDirs` は `DirectoryCsdbSource` の上に索引を作るようになり、結果は変わりません。
- `MemoryCsdbSource`（ファイル名と XML の組をメモリーに持つ実装）。テストと、先に読み込んだ内容を渡すのに使います。
- `classifyCsdbFileName`（ファイル名から種類と DMC・PMC を決める。`listCsdbObjects` と `MemoryCsdbSource` が共有）。
- `createBrexResolver(index)`（`CsdbIndex` から BREX を探す）。`createDirectoryBrexResolver(dirs)` は `createBrexResolver(CsdbIndex.fromDirs(dirs))` と同じになりました。
- `verifyDataModule` の `references.csdb` に `CsdbSource` を渡せるようにしました（これまでの `CsdbIndex` とフォルダーの一覧も引き続き受け取ります）。

### 変更

- `findApplicTables` と BREX の解決器が、ACT・CCT・PCT・BREX の中身を `readFileSync` ではなく索引の `read()` から読むようになりました。`new CsdbIndex(objects)` で `source` を与えずに作った索引は、これまでどおり `path` をファイルとして読みます。
- `CsdbSource` は同期です。`resolveReferences`・`suggestFixes`・`findApplicTables` が同期関数で、非同期にするとそれらの API を変えることになるためです。非同期にしか読めない置き場所は、先に読み込んで `MemoryCsdbSource` に渡してください。

## 0.4.0 (2026-10-27)

### 追加

- 配布物の場所と CSDB の場所を決める `resolveStackConfig`（`src/stack-config.ts`）。環境変数 `S1000D_SPEC_DIR` / `S1000D_CSDB_DIR` を先に読み、無ければ設定ファイル（既定 `~/.config/s1000d-stack/config.json`、`XDG_CONFIG_HOME` に従う、`S1000D_CONFIG` で変更可）の `specDir` / `csdbDirs` を読みます。Claude Desktop が plugin のサーバーに環境変数を渡さず、plugin の `env` の `${VAR}` も置き換えないため、MCP 3 本が共通に使う入口として足しました。置き換えられずに渡った `${VAR}` は使わず、`warnings` に理由を書きます。

## 0.3.0 (2026-10-27)

段階 2.5 の修正提案（`suggestFixes`）と、BREX の NOTATION の照合の修正。利用側の `^0.2.0` は 0.3.0 を含まないため、依存範囲を `^0.3.0` に上げてください。NOTATION の照合の修正により、除外だけの `notationRuleList` を持つ BREX に照合したときの違反の件数が変わります。

### 追加

- 修正提案（`src/fix/`、段階 2.5 の作業 1、D-19）。`suggestFixes` が `verifyDataModule` の結果から、違反ごとに直し方の候補 `Fix`（`kind` / `location` / `problem` / `candidates[]` / `confidence` / `source`、必要なら `note` と `brSeverityLevel`）を返します。候補は決定論的に決め、点数は付けず、確からしさは `exact` / `several` / `none` の 3 段階です。
  - BREX: 値の違反はルールの `objectValue`（許可値と説明文、`range` / `pattern` は `valueForm` 付き）、禁止は「取り除く」、欠落は「足す」、NOTATION は許可された一覧（`suggestBrexFixes`）。
  - XSD: libxml2 の文章にある値・要素を候補にし、文章に無いもの（型の不一致、`This element is not expected.` だけのもの、許されない属性）は XSD の定義を読んで作ります（`suggestSchemaFixes`）。定義の読み取りは `XsdIndex` / `loadXsdIndex`（`xs:include` / `xs:import` の相対パスをたどる）。
  - 参照: 情報コード・システム差異コードだけ違う DMC、CSDB にある版（`issueMismatch`）、巻だけ違う PMC、拡張子だけ違う ICN、近い id（`suggestReferenceFixes`、`nearMatches` / `editDistance`）。仕様書の章への `dmRef` は候補を作らず説明だけを返します。
  - 適用性: 製品の値が足りず判定不能になった適用性を集め（`findUndeterminedApplicability`）、ACT・CCT・PCT の値を `provide` の候補にします（`suggestApplicabilityFixes`）。
- `findApplicTables`（対象 DM の ACT・CCT・PCT を CSDB から探す）。s1000d-reader-mcp の `services/context.ts` にあった処理を、s1000d-verify-mcp と共有するために移しました。

### 修正

- NOTATION の照合で、許可（`allowedNotationFlag="1"`）が 1 つも無く除外（`"0"`）だけの BREX の層を「使ってよい NOTATION が 0 件」と読み、使われているすべての NOTATION を違反にしていた誤りを直しました。Issue 7 Chap 4.10.2.2 Para 2.2.2 のとおり `allowedNotationFlag` は基本セットに対する相対的な宣言で、基本セットを BREX で決めないときは BREX 以外の手段で範囲を決めるとされているため、この層は「挙げたものだけを違反にし、それ以外は制限しない」と読みます。判定は新しい `notationPolicy`（`closed` / `open`）で行い、`allowedNotations` は集合が決まらないとき `undefined` を返します（以前は空の集合）。Bike Samples では、Flash を除外するルール 1 件だけを持つ BREX のために出ていた NOTATION の違反 36 件が 0 件になりました。除外だけの層での NOTATION の違反には `allowedValues` が付きません。
- `findSchemaDirs` が配布物のデータ辞書（`data_dictionary_*/Files/xml_schema_flat/`）の XSD を候補に入れないようにしました。この写しは `xml.xsd` などを `http://www.w3.org/2001/xml.xsd` の絶対 URL で import しており、libxml2 がネットワークに出ようとして失敗します。「XML Schema Package」側（相対パスで import）だけを使います。

## 0.2.0 (2026-10-25)

段階 2（reader / verify）の土台。XSD 検証・参照の解決・適用性の評価・本文の読み取りを追加しました。利用側の `^0.1.0` は 0.2.0 を含まないため、依存範囲を `^0.2.0` に上げてください。

### 追加

- BREX の所在の解決（`locateBrex` / `findDefaultBrex` / `isDefaultBrexDmc` / `BrexLocateError`）。s1000d-brex-mcp にあった「ファイルのパス・DMC・省略（配布物の既定 BREX）のどれで指定されても BREX を 1 つ決める」処理を、s1000d-verify-mcp と共有するために移しました。既定 BREX は `DMC-S1000D-*-04-10-0301-00A-022A-D` をシステム差異コードを見ずに探し、中身の DMC がファイル名と一致して自分自身を参照するものを優先します。見つからない理由は `BrexLocateError.reason`（`default-not-found` / `file-not-found` / `not-brex` / `invalid-spec` / `dmc-not-found`）で返します。
- XML スキーマ（XSD）による検証（D-15、D-17）。インターフェース `SchemaValidator` と、`libxml2-wasm` による実装 `Libxml2SchemaValidator`（サブパス `@shuji-bonji/s1000d-core/xsd-libxml2`。`libxml2-wasm` は任意の peerDependency）。XSD ごとに 1 つコンパイルして使い回し、Issue 7 の Bike Samples 106 件を 0.5 秒以内で検証します。
- 配布物の中の `xml_schema_flat/` の探索（`findSchemaDirs`。版は `brex.xsd` 冒頭の `Issue number:` から読む）と、`xsi:noNamespaceSchemaLocation` から使う XSD を決める `locateXsd`。
- 検証状態 `VerificationStatus` と、整形式・XSD・BREX をまとめて行う `verifyDataModule`。s1000d-verify-mcp と s1000d-reader-mcp が同じ形で検証状態を返すための土台です。
- 参照の解決（`collectReferences` / `resolveReferences`、`verifyDataModule` の `references`）。`dmRef`（brexDmRef・applicCrossRefTableRef・pmEntry などすべての文脈）、`pmRef`、ICN（`@infoEntityIdent` → DOCTYPE の `ENTITY` 宣言 → ファイル）、`internalRef`、`applicRefId`（`applic/@id` と `referencedApplicGroupRef/applicRef/@id` の両方）を集め、参照先の有無を理由付きで返します。`issueInfo` 付きの参照は版の一致も見て、違えば `issueMismatch` を付けます。
- 本文の読み取り（`src/content/`。`readContent` / `readContentFromXml` / `countNodes`）。`descript` / `proced` / `process` / `fault` / `pm` の 5 種の内容部を、共通の形 `ContentNode` の木（section / para / list / table / figure / admonition / step / requirements / sequence / if / dialog / entry）に揃えます。手順の番号（1、1.1）を組み立て、段落の中の参照は `[→ DMC 題名]` の形で文に埋め込みつつ `refs` にも集めます。知らない要素は捨てず `unknown` として残し、名前と数を `unknownElements` に返します。他の種類は `kind: 'other'` で識別・状態部だけを対象にします。
- 適用性の評価（`src/applic/`）。ACT・CCT・PCT の読み取り（`readAct` / `readCct` / `readPct` / `productFromPct`）、`applic` の読み取り（`readApplicStatements`）、`assert` / `evaluate` の 3 値評価（`evaluateApplic` / `evaluateExpr`。applicable / notApplicable / undetermined）、データモジュール 1 件分の評価器 `ApplicEvaluator`（DM 全体の applic と要素の `@applicRefId` を and で結ぶ。`referencedApplicGroupRef/applicRef/@applicIdentValue` で別 DM の適用性リポジトリを指す形も `buildApplicRepository` で扱う）。値の照合は BREX と同じ `matchesRange`（単一値・`|`・`a~b`）。
- PMC の分解・組み立て（`parsePmc` / `formatPmc` / `parsePmcFileName` / `samePmc`）と、DMC 以外（PMC・DML・DDN・IMF・UPF・ICN）も拾う CSDB の索引（`listCsdbObjects` / `CsdbIndex`）。

### 変更

- `package.json` の `exports` にサブパス `./xsd-libxml2` を追加。`libxml2-wasm` を任意の `peerDependencies` に追加（XSD 検証を使うときだけ入れる）。
- 既存の API は変えていません。

## 0.1.0 (2026-10-24)

最初の公開。S1000D® の CSDB オブジェクトを読み、BREX に照合するための土台です。

### 追加

- DMC の分解・組み立て（`parseDmc` / `formatDmc` / `parseDmcFileName` / `formatDmcFileName` / `sameDmc` / `isBrexDmc`）
- ICN（MIC 基準・CAGE 基準）の分解・組み立て（`parseIcn` / `formatIcn` / `parseIcnFileName`）
- `xsi:noNamespaceSchemaLocation` からのスキーマ名と版の推定（`parseSchemaLocation`）
- データモジュールの識別・状態部の読み取り（`readDataModuleInfo` / `readIdentAndStatus` / `readDmRef`）
- BREX データモジュールの読み取り（`readBrex`）と SNS 検索（`lookupSns`）
- BREX への照合: 1 層・複数層・`brexDmRef` の連鎖（`checkAgainstBrexLayer` / `checkAgainstBrexLayers` / `checkAgainstBrexChain` / `resolveBrexChain`）。Issue 7 Chap 4.10.2 と Chap 7.9 の規則に沿い、各層を個別に照合する
- フォルダーを CSDB と見なす解決器（`listDataModules` / `findDataModule` / `createDirectoryBrexResolver`）
- XML の読み取りと XPath 3.1 の評価（`XmlEngine` / `defaultXmlEngine`。実装は `@xmldom/xmldom` ＋ `fontoxpath`）

### 注記

- S1000D の仕様書・スキーマ・公式サンプルは含みません。配布物を使うテスト（`npm run test:spec`）は利用者が入手したものを `S1000D_SPEC_DIR` から読みます。
- XML スキーマ（XSD）による検証は含みません。
