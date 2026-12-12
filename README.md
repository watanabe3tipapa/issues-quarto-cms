# issues-quarto-cms

GitHub Issues / Discussions を CMS（教材）として使うための Quarto ブログ テンプレート兼教材です。

GitHub の Issue や Discussion を「原稿」として書き、GitHub Actions と Node.js で Quarto 用の `.qmd` を生成し、Quarto が `quarto render` で静的サイトを作成、GitHub Pages（Project Site）で公開します。R / Python のコードブロックをそのまま実行して出力を埋め込める点が特徴で、データ分析や技術記事向けです。

公開サンプル: https://watanabe3tipapa.github.io/issues-quarto-cms/

## 主な内容・特徴

- 入力: GitHub Issues / Discussions（1投稿 = 1 Issue/Discussion）
- 変換: GitHub Actions + Node.js（指定したラベルの投稿のみを `.qmd` に変換）
- 生成: Quarto（`quarto render`）で一覧・個別ページを静的生成
- 公開: GitHub Pages（Project Site）
- Quarto によるコード実行: 記事内の R / Python コードブロックをレンダリング時に実行して図表や結果を埋め込み可能

## アーキテクチャ（概要）

| 役割 | コンポーネント | 概要 |
|---|---:|---|
| 原稿 | GitHub Issues / Discussions | 記事を書く場所（CMS の入力画面の代わり） |
| 工場 | GitHub Actions + Node.js | 公開ラベルの記事を API で取得し、Quarto 用 `.qmd` を生成 |
| 店頭 | Quarto + GitHub Pages | 一覧・個別ページを静的生成して公開 |

ワークフローの流れ（概念）:

Issue / Discussion を書く
  → ラベル `status:published` を付ける
  → GitHub Actions が自動ビルド
  → GitHub Pages で公開

## ディレクトリ構成（抜粋）

```
/
├── .github/
│   ├── ISSUE_TEMPLATE/blog-post.md
│   ├── DISCUSSION_TEMPLATE/blog-post.md
│   └── workflows/
│       ├── build.yml
│       └── labels.yml
├── scripts/
│   ├── lib/common.mjs
│   ├── lib/common.test.mjs
│   ├── build-from-issues.mjs
│   ├── build-from-discussions.mjs
│   └── build-from-both.mjs
├── posts/
│   ├── _metadata.yml
│   ├── index.qmd
│   └── {slug}/index.qmd
├── _quarto.yml
├── index.qmd
├── about.qmd
├── styles.css
├── requirements.txt
├── package.json
└── README.md
```

## セットアップ（確認できる手順のみ）

1. このリポジトリをテンプレートとして「Use this template」で自分のリポジトリを作成します。
2. 自分の情報に合わせて設定を更新します（例: `_quarto.yml` の `website.site-url` / `website.repo-url` 等）。
3. GitHub のリポジトリ設定で Pages の Source を **GitHub Actions** に設定します。
4. ラベル（`status:draft` / `status:published`）は `.github/workflows/labels.yml` によって main ブランチへ push した際に自動作成される設定があります。

ローカルでの確認に使用できるコマンド（package.json で定義されているスクリプト）:

```bash
# 記事生成（Issues + Discussions から .qmd を生成）
npm run generate

# Quarto でレンダリング
npm run render

# 生成 → レンダリング
npm run build

# ローカルプレビュー（quarto preview）
npm run dev

# テスト（node --test を使ったスモークテスト）
npm run test
```

ローカルで記事生成を試す例（README に記載の例）:

```bash
GITHUB_TOKEN=$(gh auth token) REPO=watanabe3tipapa/issues-quarto-cms npm run generate
npm run render
```

> Python のコードを含む記事をローカルで実行する場合は `pip install -r requirements.txt` 等で依存を満たしてください。

## 記事の書き方（frontmatter 等）

必須 frontmatter フィールド（README にある項目）:

- slug: URL の一部（例: `my-first-post` → `/posts/my-first-post/`）
- title: 記事タイトル
- publishedAt: 公開日時（`YYYY-MM-DD`）

任意:

- tags: タグ配列
- excerpt: 一覧用の短い説明（無ければ本文から自動生成）
- category: カテゴリ（一覧フィルタに使用）

### R / Python のコードブロック

- Quarto のレンダリング時にコードブロックを実行して結果を埋め込めます。
- Python の依存は `requirements.txt` で管理します。
- R を有効にする場合は、ワークフローや環境変数（例: `ENABLE_R`）の設定が必要になる場合があります（リポジトリ内にその旨の記載があります）。

### marimo（付属のインタラクティブノートツール）

リポジトリには marimo 関連の記述もあり、手元でノートを編集・レンダリングするための手順が示されています（例: `marimo edit notebook.py` / `quarto render notebook.py` / `quarto convert notebook.py`）。

## 公開・非公開の切り替え

公開状態はラベルで管理します。`status:published` ラベルが付いた投稿のみがサイトに表示されます。

- 公開: `status:published` を付与（必要に応じて `status:draft` を外す）
- 下書きに戻す: `status:draft` を付与（`status:published` を外す）

ラベル変更や Issue 編集で GitHub Actions が再ビルドをトリガーします。リポジトリでは定期ビルド（15分間隔を想定した schedule 設定）がある旨の記載がありますが、実際の反映速度は GitHub の状況に依存します。

## 画像の扱い

Issue / Discussion 本文にドラッグ&ドロップで貼り付けた画像（GitHub 添付 URL）は、記事生成時（GitHub Actions / `npm run generate`）に `posts/{slug}/assets/` へダウンロードされ、参照も `assets/<file>` の相対パスに書き換わります（生成物は `.gitignore` 対象で、ビルドごとに再ダウンロードされます）。ダウンロードに失敗した画像は警告を出して元の URL のまま表示します。コードフェンス内の画像表記は対象外です。

動作は環境変数 `LOCALIZE_IMAGES` で切り替えます（既定: `github`）。

- `github`（既定）: GitHub 添付画像（`user-images.githubusercontent.com` / `github.com/user-attachments` 等）のみローカル化
- `all`: 全ての http(s) 画像をローカル化（プライベートホストは除外）
- `false`: ローカル化しない（従来どおり外部 URL のまま）

## 注意点・制約

- GitHub Actions の実行完了まで数分かかる場合があります。
- `slug` は Issues / Discussions 間で重複しないようにしてください（重複時の扱いについては挙動の記載があります）。
- Discussions を利用する場合はリポジトリの Discussions 機能を有効にし、投稿用カテゴリを用意する必要があります。

## 開発・メンテナンス

- package.json に定義されたスクリプト（generate / render / build / dev / test）でローカルの生成・レンダリング・プレビューが可能です。
- スクリプトの実体は `scripts/` 以下の `.mjs` ファイル群（Issues / Discussions から Quarto 用ファイルを生成）にあります。

## ライセンス

MIT
