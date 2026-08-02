# issues-quarto-cms

**GitHub Issues / Discussions を CMS にした Quarto ブログ**のテンプレート兼教材です。

GitHub の Issue や Discussion を「原稿」として書き、GitHub Actions が自動で Quarto ブログを生成し、GitHub Pages で公開します。無料・自動化・GitHub 内完結のブログ CMS です。

- 入力: GitHub Issues / Discussions（1投稿 = 1 Issue/Discussion）
- 変換: GitHub Actions + Node.js（公開ラベルの記事だけを `.qmd` に変換）
- 生成: Quarto（`quarto render`）で一覧・個別ページを静的生成
- 公開: GitHub Pages（Project Site）

Quarto ならではの特徴として、記事内の **R / Python コードブロックがそのまま実行され**、図・表・テキストが HTML に埋め込まれます（データ分析ブログや技術記事向き）。

## アーキテクチャ

| 役割 | コンポーネント | やること |
|---|---|---|
| 原稿 | GitHub Issues / Discussions | 記事を書く場所（CMS の入力画面の代わり） |
| 工場 | GitHub Actions + Node.js | 公開ラベルの記事を API で取得し、Quarto 用 `.qmd` を生成 |
| 店頭 | Quarto + GitHub Pages | 一覧・個別ページを静的生成して公開 |

```
Issue / Discussion を書く
  → ラベル status:published を付ける
  → GitHub Actions が自動ビルド
  → GitHub Pages で公開
```

## ディレクトリ構成

```
/
├── .github/
│   ├── ISSUE_TEMPLATE/blog-post.md        # Issues 用の投稿フォーム
│   ├── DISCUSSION_TEMPLATE/blog-post.md   # Discussions 用の投稿フォーム
│   └── workflows/
│       ├── build.yml                       # 生成 + quarto render + deploy
│       └── labels.yml                     # status:published / status:draft ラベルを自動作成
├── scripts/
│   ├── lib/common.mjs                     # 共通処理（API / frontmatter解析 / 出力）
│   ├── lib/common.test.mjs                # スモークテスト（node --test）
│   ├── build-from-issues.mjs              # Issues → Quarto 用 Markdown
│   ├── build-from-discussions.mjs         # Discussions → Quarto 用 Markdown
│   └── build-from-both.mjs                # Issues + Discussions（デフォルト）
├── posts/
│   ├── _metadata.yml                      # 静的（記事共通オプション）
│   ├── index.qmd                          # 静的（記事アーカイブ一覧）
│   └── {slug}/index.qmd                   # 記事（Actions がここを再生成）
├── _quarto.yml                            # Quarto プロジェクト設定
├── index.qmd                              # LP 兼 記事一覧
├── about.qmd
├── styles.css                             # neo brutalism スタイル
├── requirements.txt                       # Python コード実行用（Jupyter 等）
├── package.json
├── .gitignore
├── DEV-MEMO.md                            # 開発メモ
└── README.md
```

## セットアップ

1. このリポジトリを「Use this template」で自分のリポジトリとして作成します。
2. 自分の情報に合わせて次を変更します。
   - `_quarto.yml` の `website.site-url` を自分の GitHub Pages URL（例: `https://username.github.io/repo-name/`）に変更
   - `_quarto.yml` の `website.repo-url` と `website.navbar.right.href` を自分のリポジトリ URL に変更
   - `about.qmd` / `index.qmd` のリンクを自分のリポジトリ URL に変更
3. GitHub の **Settings > Pages** で Source を **GitHub Actions** に変更します。
4. ラベルは `labels.yml` ワークフローが main ブランチへの push 時に自動で作成します。
   - `status:draft`: 下書き（非公開）
   - `status:published`: 公開済み
5. ローカルで試す（任意）:

   ```bash
   npm install
   npm run dev        # quarto preview（http://localhost:4321）
   npm run build      # 生成 + ビルド（_site/ を生成）
   ```

6. `status:published` ラベルを付けた Issue（または Discussion）を作成すると、GitHub Actions が自動でビルドし、GitHub Pages に公開されます。

## 記事の書き方

### frontmatter

| フィールド | 必須 | 説明 |
|---|---|---|
| `slug` | 必須 | URL の一部（例: `my-first-post` → `/posts/my-first-post/`） |
| `title` | 必須 | 記事タイトル |
| `publishedAt` | 必須 | 公開日時。`YYYY-MM-DD` 形式 |
| `tags` | 任意 | 記事のタグ（配列） |
| `excerpt` | 任意 | 一覧用の短い説明。無ければ本文から自動生成 |
| `category` | 任意 | 記事のカテゴリ（1つ）。一覧のカテゴリフィルタに使用 |

### R / Python コード

Issue / Discussion 本文にコードブロックを書くと、`quarto render` が実行して結果を埋め込みます。

````markdown
```{python}
#| label: fig-demo
#| fig-cap: "デモ図"

import matplotlib.pyplot as plt
plt.plot([1, 2, 3], [4, 5, 1])
plt.show()
```
````

- Python: デフォルト有効（`requirements.txt` で依存を管理）
- R: 必要なら `build.yml` の環境変数 `ENABLE_R` を `true` に変更

### marimo（リアクティブノートブック）

実行環境には **marimo** も同梱しています。

- 手元でインタラクティブにノートを書いて試す: `marimo edit notebook.py`
- Quarto で marimo ノートブックをそのままレンダリングする: `quarto render notebook.py`
- marimo で作ったノートを `quarto convert notebook.py` で `.qmd` に変換して記事に埋め込むこともできます。

## 公開・非公開の切り替え

公開状態はラベルで管理します。`status:published` ラベルが付いた記事だけがサイトに表示されます。

- 公開: `status:published` を付ける（`status:draft` を外す）
- 下書きに戻す: `status:draft` を付ける（`status:published` を外す）

ラベルを変更すると GitHub Actions が再ビルドし、サイトに反映されます（最大15分間隔の定期ビルドも行っています）。

## 画像の扱い

Issue / Discussion の本文に画像を**ドラッグ&ドロップ**で貼ってください。GitHub が自動で絶対 URL に変換し、そのままサイトに表示されます。

画像のダウンロード処理は実装していません。URL のまま使うことで、GitHub 仕様の変更に強いシンプルな構成にしています。

## 注意点

- GitHub Pages への反映には、Actions の実行完了まで数分かかります。
- `schedule`（15分ごと）は GitHub 側の状況により遅延することがあります。すぐ反映したい場合は `workflow_dispatch`（手動実行）か、ラベル変更・Issue 編集でトリガーされます。
- 記事の `slug` は Issues / Discussions 間で**重複しない**ようにしてください（重複した場合、後から処理される Discussions 側はスキップされます）。
- Discussions を使うにはリポジトリの **Settings > Features** で Discussions を有効化し、投稿用カテゴリを用意する必要があります。

## ローカル実行（記事生成を試す場合）

```bash
GITHUB_TOKEN=$(gh auth token) REPO=watanabe3tipapa/issues-quarto-cms npm run generate
npm run render
```

> 記事に Python コードを含む場合は `pip install -r requirements.txt`（または venv）が必要です。

## ライセンス

MIT
