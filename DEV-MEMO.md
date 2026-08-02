# DEV-MEMO

GitHub Issues / Discussions を CMS にした Quarto ブログの開発メモ。

## 設計判断

- 記事ディレクトリ: フラット構造 `posts/{slug}/index.qmd`
- コード実行: Python をデフォルト有効、R は環境変数 `ENABLE_R` でオプション
- 画像: 外部 URL のまま（GitHub が自動変換した URL を参照、ダウンロード処理なし）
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

`quarto render` はプロジェクトルートの `*.md`（`PLAN.md` / `DEV-MEMO.md`）も render 対象にする。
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
- 画像ローカル保存オプション（`assets/` へのダウンロード）
- `scripts/` に Discussion 投稿ヘルパー（`createDiscussion` + `addLabelsToLabelable`）を実装して投稿を1ステップ化
