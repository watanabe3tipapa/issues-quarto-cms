# DEV-MEMO

GitHub Issues / Discussions を CMS にした Quarto ブログの開発メモ。

## 設計判断

- 記事ディレクトリ: フラット構造 `posts/{slug}/index.qmd`
- コード実行: Python をデフォルト有効、R は環境変数 `ENABLE_R` でオプション
- 画像: ビルド時に GitHub 添付画像を `posts/{slug}/assets/` へダウンロードし相対参照に書き換え（`LOCALIZE_IMAGES`、既定 `github`。詳細は末尾の追録参照）
- 出力先: `quarto render` → `_site/` → GitHub Pages (Project Site)

## ディレクトリ構成

```
.
├── .github/
│   ├── ISSUE_TEMPLATE/blog-post.md
│   ├── ISSUE_TEMPLATE/config.yml
│   ├── DISCUSSION_TEMPLATE/blog-post.md
│   └── workflows/
│       ├── build.yml        # 生成 + quarto render + deploy
│       └── labels.yml       # status:draft / status:published ラベル作成
├── scripts/
│   ├── lib/common.mjs       # API / frontmatter 解析 / 出力（Quarto 向け）
│   ├── lib/common.test.mjs  # スモークテスト（node --test）
│   ├── build-from-issues.mjs
│   ├── build-from-discussions.mjs
│   └── build-from-both.mjs
├── posts/                   # CMS が生成（_metadata.yml / index.qmd は静的）
│   ├── _metadata.yml
│   ├── index.qmd
│   └── {slug}/index.qmd     # 生成物
├── _quarto.yml
├── index.qmd
├── about.qmd
├── styles.css
├── requirements.txt         # Python コード実行用（jupyter 等）
├── package.json
├── .gitignore
└── README.md
```

## frontmatter 変換（Astro → Quarto）

| Astro | Quarto | 備考 |
|---|---|---|
| `slug` | （なし） | ディレクトリ名で表現。frontmatter に含めない |
| `title` | `title` | そのまま |
| `publishedAt` | `date` | `YYYY-MM-DD` |
| `tags` | `tags` | 配列 |
| `excerpt` | `description` | 一覧用の短い説明 |
| `category` | `categories` | 配列化して 1 要素目に入れる |
| — | `discussionId` | Discussions の番号。コメント連携用に frontmatter へ保存 |

## 注意点・トラブルシュート

### posts/_metadata.yml の保護

CMS スクリプトは `posts/` 配下を毎回再生成するが、**サブディレクトリのみ削除**する。
`posts/_metadata.yml` と `posts/index.qmd` は静的ファイルとして温存する。

### Base URL（Project Site）

`https://watanabe3tipapa.github.io/issues-quarto-cms/` で公開。
Quarto は内部リンクを相対パスで生成するためサブパス配下でも動作する。
`_quarto.yml` の `website.site-url` は OG / サイトマップ用に設定。

### YAML 出力

手組み YAML はエスケープ事故の恐れがあるため、`gray-matter` の `matter.stringify()` を使用する。

### コード実行

- `execute.freeze: auto`（1 ビルド内の再計算抑制。CI での `_freeze` キャッシュは警告が出るため導入していない。後述「環境」参照）
- Python: `setup-python` + `requirements.txt`。デフォルトで有効。
- R: `r-lib/actions/setup-r` + `setup-r-dependencies`。ワークフロー変数 `ENABLE_R` を `true` にすると有効化。
- 記事にコードブロックがなければ実質無視される（ビルド時間への影響は小さい）。

### ドラフト

公開状態は **GitHub ラベル（`status:published` / `status:draft`）だけで管理**する。
スクリプトは `status:published` ラベル付きの記事だけを取得するため、frontmatter の `draft` 判定は実装しない（`parseQuartoPost` に `draft` フィールドは無い）。
`quarto render --draft` は使わない。

### slug 重複

Issues / Discussions 間で slug が重複した場合、後から処理する Discussions 側をスキップする。

## メンテ手順

- 記事追加: Issue / Discussion に `status:published` ラベルを付ける → Actions が自動ビルド
- ローカル確認: `npm run generate` → `npm run render`
- 完全ビルド: `npm run build`

## ローカル実行

```bash
GITHUB_TOKEN=$(gh auth token) REPO=watanabe3tipapa/issues-quarto-cms npm run generate
npm run render
npm run dev   # quarto preview
```

---

## 実装メモ（2026-08-02 追録）

### 確認された設計判断（実装確定）

- 記事ディレクトリ: **フラット** `posts/{slug}/index.qmd`
- コード実行: **Python デフォルト有効**、R は `ENABLE_R` でオプション
- 画像: **外部 URL のまま**（ダウンロード処理なし）

### 実装で判明した Quarto 固有の注意点

#### 1. ルートの `.md` ファイルが render 対象になる

`quarto render` はプロジェクトルートの `*.md`（`DEV-MEMO.md` 等）も render 対象にする。
コードフェンス（`{python}` 等）を含む `.md` は

> `ERROR: You must use the .qmd extension for documents with executable code.`

で失敗する。対策として `_quarto.yml` に **`project.render` の明示リスト**を設定済み:

```yaml
project:
  render:
    - index.qmd
    - about.qmd
    - posts/
```

#### 2. js-yaml が日付文字列を引用符で囲む

`matter.stringify()`（js-yaml）は `date: 2026-08-01` のような日付風スカラーを
`date: '2026-08-01'` と引用符付きで出力する。Quarto が日付として扱えなくなる恐れがあるため、
`writeQuartoPost` では **`new Date(\`${date}T00:00:00Z\`)`（UTC 正午指定）を渡して出力後に
`YYYY-MM-DD` へ正規化**する。UTC を明示しないとローカルタイムゾーンの影響で日付がずれる。

```js
const doc = matter
  .stringify(md, { date: new Date(`${post.date}T00:00:00Z`), ... })
  .replace(/^date: \d{4}-\d{2}-\d{2}T00:00:00\.000Z$/m, `date: ${post.date}`);
```

#### 3. draft はラベル管理に一本化

frontmatter の `draft` フィールドは実装しない。公開制御は `status:published` ラベルで行い、
スクリプトはラベル付きの記事だけを取得する（本メモ冒頭の「ドラフト」節のとおり）。

#### 4. Python 実行には Jupyter が必要

- ローカル: macOS は PEP 668 でシステム Python に直接インストール不可 → **venv を使う**。
  `quarto check` / render が `Jupyter is not available` と警告したら Jupyter 未導入の合図。
- CI: `pip install -r requirements.txt`（`jupyter` 含む）で対応済み。
- 記事にコードブロックが無ければ Python なしでも render は成功する。
- 実行環境には **marimo** も同梱（`requirements.txt`）。`marimo edit notebook.py` / `quarto render notebook.py` に使用。

#### 5. 空の `posts/` で listing の WARN が出る

記事が無い状態で `posts/index.qmd` の listing が

> `WARN: The listing in 'posts/index.qmd' ... doesn't match any files or folders.`

と警告する。無害（render は成功）。記事が 1 件でも存在すれば消える。

---

## 重要トピック：Discussion へのラベル付与は GraphQL で自動化できる

**結論**: GitHub には `updateDiscussionLabels` mutation は無いが、
汎用の `addLabelsToLabelable` mutation を使えば **Discussion にもラベルを付けられる**。
Discussion は `Labelable` インターフェースを実装しているため。

### 背景

この CMS では「`status:published` ラベル付きの記事だけを公開」する。
Issue はテンプレートでラベルが付くので作成1ステップだが、
Discussion はラベル付与が **Web UI でのみ可能** だと思われており、
「作成 → 手動でラベル付与」の2ステップと運用ドキュメントにも書いていた。

調査の結果、これは誤りで、**GraphQL からラベル付与を完全自動化できる**ことが判明。

### 検証した事実

1. **`updateDiscussionLabels` mutation は存在しない**（スキーマ検索で `undefinedField` エラー）
2. `updateDiscussion` の input は `title` / `body` / `categoryId` のみで **labelIds は受け付けない**
3. Discussion 型は `Labelable` インターフェースを実装している（GraphQL スキーマで確認）
4. `addLabelsToLabelable(input: {labelableId, labelIds})` が使える（`labelableId` = Discussion の ID）

### 実装例

```graphql
# 1) status:published ラベルの ID を取得
query {
  repository(owner: "watanabe3tipapa", name: "issues-quarto-cms") {
    labels(first: 20) { nodes { id name } }
  }
}
# → status:published の id を控える（例: "LA_kwDOTq-6_88AAAACuYLADw"）

# 2) Discussion の ID は createDiscussion の戻り値（discussion.id）かクエリで取得

# 3) ラベル付与
mutation($labelableId: ID!) {
  addLabelsToLabelable(input: {
    labelableId: $labelableId
    labelIds: ["LA_kwDOTq-6_88AAAACuYLADw"]
  }) {
    labelable { ... on Discussion { number title labels(first: 10) { nodes { name } } } }
  }
}
```

### 関連する mutation

| 操作 | mutation |
|---|---|
| ラベル追加 | `addLabelsToLabelable` |
| ラベル除去（指定） | `removeLabelsFromLabelable` |
| ラベル全除去 | `clearLabelsFromLabelable` |

### Discussion 作成時の注意

- `createDiscussion` は **`categoryId` が必須**（`repositoryId` / `title` / `body` / `categoryId`）
- Discussion カテゴリは **API で作成できない**（`createDiscussionCategory` は存在しない）
  → カテゴリ作成・Discussion の有効化は Web UI（Settings > Features > Discussions）で行う
- 投稿用カテゴリが無い場合、デフォルトの `General` を使う

### この発見の意味（今後）

- Discussion 投稿フローを **Issue と同じ1ステップ（API で作成＋ラベル付与）**に自動化できる
- 例: スクリプト/CLI で「Discussion 作成 → ラベル付与」まで一括実行可能
- TODO: `scripts/` に Discussion 投稿ヘルパー（`createDiscussion` + `addLabelsToLabelable`）を実装すると運用が楽になる

### 検証結果

- `npm test`: `node --test` 4 件すべて pass
  - `parseQuartoPost` のフィールド変換 / 必須項目欠落エラー / `buildExcerpt` フォールバック / `writeQuartoPost` の書き出し
- `quarto render`（ローカル venv + Jupyter）:
  - Python コードブロック → `fig-demo-output-1.png` が生成され HTML に埋め込み
  - 外部画像 URL はそのまま参照
  - `_site/` に `sitemap.xml`（`site-url` 反映）/ `search.json` / `listings.json` を生成
- 動作確認用サンプル記事 `posts/hello-quarto/` は検証後に削除済み（生成物のため gitignore 対象）

### 環境

- Quarto: 1.9.37（CI では `quarto-dev/quarto-actions/setup@v2` で `version: 1.9.37` にピン）
- Node: v25.9.0（ローカル）/ 22（CI）
- CI では `actions/upload-pages-artifact@v3` + `deploy-pages@v4` で `_site/` を公開
- `permissions` に **`actions: write`** を設定（`setup-node` の npm キャッシュ / `setup-python` の pip キャッシュの保存に必要。無いと cache write が拒否され警告が出る）
- 明示的な `actions/cache` による `_freeze` キャッシュは **削除した**。理由: 生成される `posts/` はチェックアウト時に存在しないため `hashFiles('posts/**')` が常に同一 → キーが変わらず、並行ビルド（`cancel-in-progress`）とキャッシュ予約が競合して `Cache reservation failed` の警告を毎回出す割に効果が薄いため（`freeze: auto` は 1 ビルド内の再計算抑制で十分）

### 今後の TODO（未対応）

- `discussionId` を使った「GitHub でコメントする」リンクの実装
- ~~画像ローカル保存オプション（`assets/` へのダウンロード）~~ → 実装済み（末尾の追録参照）
- `scripts/` に Discussion 投稿ヘルパー（`createDiscussion` + `addLabelsToLabelable`）を実装して投稿を1ステップ化

---

## 運用記録（2026-08-02 追録）

### 初回公開までの流れ（実施済み）

1. **リポジトリ初期化**
   - `git init` → ブランチを `main` に設定（`git symbolic-ref HEAD refs/heads/main`）
   - 未コミット（unborn）のうちに `master` → `main` にしておかないと、workflow の `branches: [main]` トリガーが動かない
2. **初回コミット + push**
   - `feat: init Quarto CMS from GitHub Issues/Discussions`（`1bd0540`）
   - リモート `origin` を追加し `git push -u origin main`
   - GitHub 側でデフォルトブランチ = `main` になることを確認
3. **Pages 有効化**（Web UI: Settings > Pages > Source = GitHub Actions）
4. **記事を Issue として12件投稿**（`status:published` ラベル付き）
   - 投稿前に `parseQuartoPost` で frontmatter を一括検証（slug 重複・date 形式）
   - Issue はテンプレートで `status:draft` が付くため、`gh issue create --label status:published` で直接公開
5. **Discussion を有効化**（Web UI: Settings > Features > Discussions）→ デフォルトカテゴリ6種が自動作成
   - ただしカテゴリ作成は API 不可のため Web UI 操作が必須
6. **Discussion を2件投稿**（GraphQL `createDiscussion` + `addLabelsToLabelable`）
   - 投稿カテゴリは `General`（`blog` カテゴリは未作成のため）
   - 本文の frontmatter `category: blog` は GitHub の Discussion カテゴリとは独立

### 記事の一覧（14件公開中）

**Issue から（12件）** — Quarto のメリット4本 / CMS 解説4本 / marimo・Python実例・Astro比較

**Discussion から（2件）**
| # | slug | タイトル |
|---|---|---|
| 13 | `astro-vs-quarto-tech-stack` | Astro と Quarto の技術スタックを徹底比較する |
| 14 | `other-static-site-tools` | 他のツールの利用可能性：GitHub Issues CMS に使える代替ツールを検討する |

### Discussion 投稿の実操作手順（GraphQL）

```bash
# 1) Discussion 作成（General カテゴリ）
gh api graphql --input payload.json
# payload.json = { "query": "mutation($repo:ID!,$title:String!,$body:String!,$cat:ID!){ createDiscussion(input:{repositoryId:$repo,title:$title,body:$body,categoryId:$cat}){ discussion{ id number url } } }", "variables": {...} }

# 2) ラベル付与（labelableId = discussion.id）
gh api graphql -f query='mutation($labelableId: ID!) {
  addLabelsToLabelable(input: {labelableId: $labelableId, labelIds: ["LA_kwDOTq-6_88AAAACuYLADw"]}) {
    labelable { ... on Discussion { number labels(first: 10) { nodes { name } } } }
  }
}' -F labelableId="D_kwDOTq-6_84AoNI4"
```

### ビルド運用で学んだこと

- **Issue / Discussion のイベントで build.yml が大量に起動**するが、`concurrency: { group: pages, cancel-in-progress: true }` により途中のビルドはキャンセルされ、最終ビルドが全記事を反映する（安心して良い）
- ただしキャンセルされたジョブとの **キャッシュ予約競合**で `actions/cache` の save が失敗する警告が出る → `_freeze` キャッシュは削除した（後述「環境」参照）
- ビルド所要時間の実績: 依存インストール + Python コード実行を含めて約1.5〜2分
- Discussion トリガー（`discussion: types: [labeled]`）でビルドが起動することを確認

### 現在の公開状態

- 記事: **14件**（Issue 12 + Discussion 2）すべて公開済み（HTTP 200）
- sitemap: 17 URL（記事14 + index / about / posts 一覧）
- サイト: https://watanabe3tipapa.github.io/issues-quarto-cms/

---

## 総点検（2026-08-02 追録）

### 堅牢化のため実施した修正

- **投稿単位のエラー処理**: `build-from-*.mjs` で1件の frontmatter ミスでもビルド全体が落ちないよう、記事ごとに try/catch でスキップして継続するようにした。全記事が失敗した場合のみ exit code 1。
- **slug サニタイズ**: `sanitizeSlug()` を追加（小文字化・`[a-z0-9-]` 以外を `-` に置換・先頭末尾の `-` 除去・100文字上限）。パストラバーサルを防止。既存 slug への影響なし（テスト追加）。
- **Search API のページネーション**: Issues 取得を `per_page=100` × 最大10ページに拡張（1000件まで）。従来は100件超で古い記事が黙って消える恐れがあった。
- **RSS フィードの実装**: 記事5の「RSS 相当のフィード」記述は実在しなかった。`index.qmd` の listing に `feed: true` を追加し、`_site/index.xml`（RSS 2.0）が実際に生成されることを確認。ナビバーに RSS アイコンも追加。
- **`.gitignore` に `.venv/` を明示追加**（ローカル開発時の venv 誤コミット防止）。

### 残っている課題（未対応）

- `discussionId` を使った「GitHub でコメントする」リンクの実装（TODO 参照）
- ~~画像ローカル保存オプション（`assets/` へのダウンロード）~~ → 実装済み（末尾の追録参照）
- `scripts/` に Discussion 投稿ヘルパーを実装して投稿を1ステップ化
- freeze を使わないため毎回全 Python コードを再実行（ビルド約1.5〜2分）
- `v: {python}` コードブロックの非実行表示（動作はしているが画面表示の確認ができていない）
- 検証済みではないもの: OpenGraph 画像の表示、`v:` ブロックの見た目

### ローカル検証環境メモ

- ローカル render には venv が必要: `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`
- その後 `source .venv/bin/activate && quarto render`
- ローカルは Python 3.14（CI は 3.12）だが render 成功を確認済み

---

## アイキャッチ自動生成（2026-08-11 追録）

### 背景

Quarto の grid listing は、記事に **図（generated figure）があれば先頭図を自動サムネイル**にし、無ければ空白のプレースホルダー（ベタ塗り）になる。チャート記事は現状維持し、それ以外に自動アイキャッチを付けた。

### 実装（`scripts/eyecatch.mjs`）

- `quarto render`（本番 render）の**後**に実行する post-render ステップ
- 各 `posts/{slug}/` を走査し、**出力 `_site/posts/{slug}/index_files/` に図版が無い記事だけ** `cover.svg` を生成して frontmatter に `image: cover.svg` を注入
- 続けて `quarto render index.qmd posts/index.qmd` で **listing 2ページだけ再 render**（Python 再実行なし・数秒）→ カードと RSS が最新化
- SVG は slug のハッシュから6種の neo brutalism パレットとモチーフ配置を決定的に選定。タイトルはトークン（ASCII 語を分割しない）単位で最大3行に自動折り返し
- cover.svg はソース `posts/{slug}/` と `_site/posts/{slug}/` の両方に書く（ターゲット render は記事本体を再レンダーしないため）

### 注意点（検証済み）

- Quarto が自動サムネイルに使う図版は **`_site` 出力側の `index_files/`**。ソース `posts/{slug}/` を見るのは誤検出になる（最初にハマった点）
- `image:` frontmatter は **listing カードと RSS にのみ影響**し、記事ページ本文には表示されない（確認済み）
- YAML 値が `*` で始まる場合は引用符が必要（`contents: "*/index.qmd"`）※ listings の既知の罠
- 再ビルド時は build-from-both が frontmatter を上書きするため、毎回 eyecatch が再注入する（冪等）

---

## 画像ローカル保存（2026-12-12 追録）

### 実装（`scripts/lib/common.mjs`）

- `applyImageLocalization()` を `build-from-{both,issues,discussions}.mjs` の parse 直後に挟む。`localizeImagesInMarkdown()` が本文画像をダウンロードし、`posts/{slug}/assets/<file>` に保存して参照を相対パスに書き換える（Quarto が `_site/posts/{slug}/assets/` へコピーすることを検証済み）
- 対象記法: Markdown 画像（インライン・参照定義・`<url>` 形式）、HTML `<img src>`。フェンスコードブロック（``` / ~~~）内は対象外（`how-to-write-posts` の例示画像を誤って取得しないため）
- ファイル名: URLパス末尾の sanitize 済み basename。拡張子が無い場合は Content-Type から付与（`user-attachments/assets/<uuid>` → `<uuid>.jpg` 等）。同名衝突時は URL の sha256 先頭8桁で回避

### 環境変数 `LOCALIZE_IMAGES`（既定 `github` = 有効）

| 値 | 動作 |
|---|---|
| 未指定 / `true` / `github` | GitHub 添付のみ（`user-images.githubusercontent.com`、`github.com/user-attachments/`、`/assets/` 形式） |
| `all` | 全 http(s) 画像（localhost / プライベートIP / `.local` 等は除外） |
| `false` / `0` / `off` | 無効（従来動作） |

### 失敗時の扱い

- タイムアウト 15 秒・サイズ上限 10 MiB・非画像 Content-Type は失敗として警告（`[warn] Image download failed ...`）を出し、元の URL のまま継続する（1件の失敗でビルドを落とさない。既存の投稿単位エラー処理と同じ方針）
- 認証情報は外部へ送らない（Authorization ヘッダなし）。ダウンロード先は GitHub 公開添付 URL を想定
- 生成物は `posts/*/` ごと `.gitignore` 対象のため、画像もリポジトリには含まれず、毎ビルド再ダウンロードされる

### 検証

- `npm test`: 9件 pass（モード解決・対象判定・ダウンロードと書き換え・フェンス除外・失敗時継続・off モード）
- 実データ `npm run generate`: 17記事（Issue 15 + Discussion 2）生成、警告なし（現行記事に実画像は無く、#7 のプレースホルダはフェンス内で正しくスキップ）
- 合成記事で `quarto render`: `assets/pic.png` が `_site` へコピーされ `<img src="assets/pic.png">` になることを確認（検証後削除）
