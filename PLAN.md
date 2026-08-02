# NEW PLAN

元のサイト”https://watanabe3tipapa.github.io/issues-astro-cms/”


GitHub Issues / Discussions を CMS として使い、Astro で静的サイトを生成する構成が説明されています。  
この設計を **Quarto** に置き換える場合、CMS 部分（GitHub API から Markdownを生成する仕組み）はほぼそのまま流用し、Astro のビルド部分だけを Quarto の `quarto render` に置き換える形で実現できます。

以下、Quarto で CMS を実現するための具体的な案です。

---

## 1. 全体アーキテクチャ（Astro → Quarto への置き換え）

Astro 構成（PDFより要約）:

- GitHub Issues / Discussions を CMS として利用
- GitHub Actions で Node.js スクリプトを実行し、GitHub API から Issue/Discussion を取得
- `src/content/posts/{slug}.md` を生成（frontmatter + Markdown本文）
- Astro の Content Collections で `posts` を読み込み、`astro build` で静的サイトを生成
- `dist/` を GitHub Pages にデプロイ

これを Quarto に置き換えると:

- CMS 部分（GitHub API からの Markdown生成）は **ほぼそのまま** 利用
- Astro の `src/content/posts/*.md` の代わりに、Quarto の `posts/*.qmd` を生成
- `astro build` の代わりに `quarto render` で `_site/` を生成
- `_site/` を GitHub Pages にデプロイ

---

## 2. Quarto プロジェクトの基本構成

### 2.1 ディレクトリ構造（例）

```
.
├── .github/
│   ├── ISSUE_TEMPLATE/blog-post.md      # Issue テンプレート
│   ├── ISSUE_TEMPLATE/config.yml
│   ├── DISCUSSION_TEMPLATE/blog-post.md # Discussion テンプレート
│   ├── dependabot.yml
│   └── workflows/
│       ├── build-both.yml               # Issues + Discussions から生成
│       ├── build-issues.yml             # Issues のみ
│       └── build-discussions.yml        # Discussions のみ
├── scripts/
│   ├── lib/common.mjs                   # env, fetch, frontmatter など
│   ├── build-from-both.mjs              # Issues + Discussions → posts/*.qmd
│   ├── build-from-issues.mjs            # REST Search API 版
│   └── build-from-discussions.mjs       # GraphQL API 版
├── posts/                               # Quarto のブログ記事ディレクトリ
│   ├── _metadata.yml                    # posts 共通のオプション
│   └── {slug}/index.qmd                 # 各記事（CMS で生成）
├── _quarto.yml                          # Quarto プロジェクト設定
├── index.qmd                            # トップページ（記事一覧）
├── about.qmd                            # 固定ページ
├── styles.css                           # カスタム CSS
└── package.json                         # Node.js スクリプト用
```

### 2.2 `_quarto.yml` の例

```yaml
project:
  type: website
  output-dir: _site

website:
  title: "Quarto Issues CMS"
  repo-url: https://github.com/yourname/quarto-issues-cms
  page-navigation: true
  navbar:
    left:
      - href: index.qmd
        text: Home
      - href: about.qmd
        text: About
      - href: posts/
        text: Posts

format:
  html:
    theme: cosmo
    css: styles.css
```

Quarto は `posts/` 内の `.qmd` を自動的にブログ記事として扱い、`index.qmd` で一覧表示できます[Quarto](https://quarto.org/docs/websites/website-blog.html)。

---

## 3. CMS 部分（GitHub Issues / Discussions → Quarto 記事）

PDF の Astro 向けスクリプトを、Quarto 用に少し修正して流用します。

### 3.1 スクリプトの役割

- GitHub REST API / GraphQL API で `status:published` ラベル付きの Issue / Discussion を取得
- 各 Issue/Discussion から `slug`, `title`, `publishedAt`, `tags`, `excerpt`, `category` などを frontmatter として抽出
- `posts/{slug}/index.qmd` を生成（frontmatter + Markdown本文）

Astro 版との主な違いは:

- 出力先が `src/content/posts/{slug}.md` → `posts/{slug}/index.qmd`
- `.md` → `.qmd`（Quarto Markdown）
- frontmatter のスキーマを Quarto の仕様に合わせる（`date` など）

### 3.2 `build-from-both.mjs`（Quarto 向けのイメージ）

```js
// scripts/lib/common.mjs はほぼそのまま利用
import { REPO, GITHUB_TOKEN, cleanDir, parsePost } from './lib/common.mjs';
import { writeFile, mkdir } from 'fs/promises';
import path from 'path';

const POSTS_DIR = 'posts';

async function writePost(post) {
  const { slug, title, publishedAt, tags, excerpt, category, bodyMarkdown } = post;
  const dir = path.join(POSTS_DIR, slug);
  await mkdir(dir, { recursive: true });

  const frontmatter = {
    title,
    date: publishedAt, // Quarto では date が一般的
    categories: category ? [category] : [],
    tags: tags || [],
    description: excerpt,
  };

  const qmdContent = `---
${Object.entries(frontmatter)
  .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
  .join('\n')}
---

${bodyMarkdown}
`;

  await writeFile(path.join(dir, 'index.qmd'), qmdContent, 'utf8');
}

// Issues / Discussions から posts を生成するロジックは Astro 版とほぼ同じ
// （fetch 部分はそのまま、writePost だけ Quarto 向けに変更）
```

---

## 4. GitHub Actions ワークフロー

### 4.1 `build-both.yml`（Issues + Discussions から Quarto サイト生成）

```yaml
name: Build Quarto Blog (Issues + Discussions)

on:
  push:
    branches: [main]
  issues:
    types: [opened, edited, labeled, unlabeled]
  discussion:
    types: [created, edited, labeled, unlabeled]

jobs:
  build:
    runs-on: ubuntu-latest
    concurrency: pages

    steps:
      - uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: Install dependencies
        run: npm ci

      - name: Generate posts from Issues and Discussions
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: node scripts/build-from-both.mjs

      - name: Setup Quarto
        uses: quarto-dev/quarto-actions/setup@v2

      - name: Render Quarto site
        run: quarto render

      - name: Upload artifact
        uses: actions/upload-pages-artifact@v3
        with:
          path: _site

  deploy:
    needs: build
    if: github.ref == 'refs/heads/main'
    permissions:
      pages: write
      id-token: write

    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}

    steps:
      - name: Deploy to GitHub Pages
        id: deployment
        uses: actions/deploy-pages@v4
```

- `quarto render` で `_site/` を生成し、それを Pages にデプロイします[Quarto](https://quarto.org/docs/output-formats/html-publishing.html)。
- `quarto-actions/setup` で Quarto CLI をインストールします[quarto-actions](https://github.com/quarto-dev/quarto-actions)。

---

## 5. Quarto 側の記事一覧・個別ページ

### 5.1 `index.qmd`（ホームページ）

Quarto のブログ機能を使うと、`posts/` 内の記事を自動的に一覧表示できます[Quarto](https://quarto.org/docs/websites/website-blog.html)。

```yaml
---
title: "Quarto Issues CMS"
listing: posts
listing-type: grid
---
```

これで `posts/` 内の記事がグリッド形式で表示されます。

### 5.2 `posts/[slug]/index.qmd`（個別記事）

CMS スクリプトが生成するファイルです。frontmatter は Quarto の仕様に合わせます。

```yaml
---
title: "My First Post"
date: 2026-08-01
categories: ["blog"]
tags: ["tutorial", "cms"]
description: "This is a sample post generated from a GitHub Issue."
---
```

---

## 6. Astro との比較・メリット／デメリット

### 6.1 共通点

- GitHub Issues / Discussions を CMS として利用する設計はそのまま
- GitHub Actions による自動ビルド・デプロイの流れもほぼ同じ
- Markdown ベースのコンテンツ管理

### 6.2 Quarto 特有のメリット

- R / Python / Julia のコード実行・可視化を記事に埋め込める[Quarto](https://quarto.org/docs/computations/)  
  → データ分析ブログや技術記事に向く
- 書籍・レポート・プレゼンなど、同じプロジェクトで多様な出力が可能
- テーマやフォーマット（HTML, PDF, Word など）の切り替えが容易

### 6.3 注意点

- Astro の Content Collections のような型安全なスキーマ検証は、Quarto 単体では提供されていない（YAML frontmatter は自由形式）
- UI のカスタマイズは CSS / HTML テーマで行う必要があり、Astro のコンポーネントシステムほど柔軟ではない

---

## 7. まとめ

Astro で実現されている「GitHub Issues / Discussions を CMS として使う」構成は、Quarto でもほぼ同じ設計で再現できます。

- CMS 部分（GitHub API → Markdown生成）は Astro 版のスクリプトをほぼそのまま流用
- 出力先を `src/content/posts/*.md` から `posts/*/index.qmd` に変更
- `astro build` の代わりに `quarto render` で `_site/` を生成
- GitHub Actions で Quarto CLI をセットアップし、`_site/` を GitHub Pages にデプロイ

この構成にすることで、  
- GitHub の Issue / Discussion をそのまま記事編集インターフェースとして使いつつ  
- Quarto の強力な文書生成・コード実行機能を活かした CMS サイト  
を構築できます。

もし具体的な `build-from-both.mjs` の Quarto 向け実装や、`_quarto.yml` の詳細設定が必要でしたら、その部分だけ掘り下げてご説明することも可能です。


---

前回の回答では「Astro の CMS 構成を Quarto に移植する」方針を示しましたが、今回はそれを**より実装寄りにブラッシュアップ**し、  
- CMS スクリプトの Quarto 向け具体例  
- Quarto のブログ機能を活かした UI/UX  
- GitHub Actions の最適化  
- Astro 版との差分をどう埋めるか  
を中心に整理します。

---

## 1. CMS スクリプトのブラッシュアップ（Quarto 向け）

### 1.1 frontmatter の正規化とスキーマ

Astro では `content.config.ts` で `slug` を必須にしていましたが、Quarto では `slug` はファイルパスで表現されるため、frontmatter は Quarto の慣例に合わせます。

**`scripts/lib/common.mjs`（抜粋）**

```js
import matter from 'gray-matter';
import { z } from 'zod';

// Quarto 向け frontmatter スキーマ
export const quartoPostSchema = z.object({
  title: z.string(),
  date: z.union([z.string(), z.date()]).transform((v) => new Date(v)),
  categories: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  description: z.string().optional(),
  draft: z.boolean().default(false),
});

export function parseQuartoPost(issueOrDiscussion) {
  const { data, content } = matter(issueOrDiscussion.body ?? '');

  // slug は Issue/Discussion のタイトルから生成（Astro 版と同様）
  const slug = issueOrDiscussion.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  const frontmatter = quartoPostSchema.parse({
    title: issueOrDiscussion.title,
    date: issueOrDiscussion.createdAt,
    categories: data.category ? [data.category] : [],
    tags: data.tags ?? [],
    description: data.excerpt,
    draft: data.status !== 'published',
    ...data,
  });

  return {
    slug,
    frontmatter,
    bodyMarkdown: content,
  };
}
```

- `slug` はファイルパス（`posts/{slug}/index.qmd`）として扱い、frontmatter には含めない  
- `date` は Quarto の標準フィールドとして利用  
- `draft: true` の場合は `quarto render` で `--draft` を指定するか、別途フィルタリング

### 1.2 画像・添付ファイルの処理

GitHub Issues / Discussions にアップロードされた画像は `https://user-images.githubusercontent.com/...` のような URL になります。  
Quarto では `_site/` にコピーされるため、CMS スクリプトでローカルパスに変換するか、そのまま外部 URL として扱うか設計します。

**例：ローカルにコピーする場合**

```js
import { writeFile } from 'fs/promises';
import path from 'path';
import fetch from 'node-fetch';

async function downloadImage(url, localPath) {
  const res = await fetch(url);
  const buffer = await res.buffer();
  await writeFile(localPath, buffer);
}

// Markdown 内の GitHub ユーザー画像 URL を /assets/posts/{slug}/{filename} に置換
function replaceImageUrls(markdown, slug) {
  return markdown.replace(
    /https:\/\/user-images\.githubusercontent\.com\/([^)\s]+)/g,
    (match, pathSegment) => {
      const filename = pathSegment.split('/').pop();
      return `/assets/posts/${slug}/${filename}`;
    }
  );
}
```

- `public/assets/posts/{slug}/` に画像を保存し、Quarto が `_site/` にコピーする  
- Markdown 内の URL を相対パスに置換

### 1.3 `build-from-both.mjs`（Quarto 向け完成イメージ）

```js
import { REPO, GITHUB_TOKEN, cleanDir, parseQuartoPost } from './lib/common.mjs';
import { writeFile, mkdir } from 'fs/promises';
import path from 'path';

const POSTS_DIR = 'posts';

async function writeQuartoPost(post) {
  const { slug, frontmatter, bodyMarkdown } = post;
  const dir = path.join(POSTS_DIR, slug);
  await mkdir(dir, { recursive: true });

  const qmdContent = `---
${Object.entries(frontmatter)
  .map(([k, v]) => {
    if (Array.isArray(v)) {
      return `${k}:\n${v.map((item) => `  - ${JSON.stringify(item)}`).join('\n')}`;
    }
    return `${k}: ${JSON.stringify(v)}`;
  })
  .join('\n')}
---

${bodyMarkdown}
`;

  await writeFile(path.join(dir, 'index.qmd'), qmdContent, 'utf8');
}

export async function main() {
  await cleanDir(POSTS_DIR);

  const issues = await fetchIssues({ repo: REPO, token: GITHUB_TOKEN, label: 'status:published' });
  const discussions = await fetchDiscussions({ repo: REPO, token: GITHUB_TOKEN, label: 'status:published' });

  for (const item of [...issues, ...discussions]) {
    const post = parseQuartoPost(item);
    await writeQuartoPost(post);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(console.error);
}
```

---

## 2. Quarto ブログ機能のブラッシュアップ

### 2.1 `_quarto.yml` の拡張

```yaml
project:
  type: website
  output-dir: _site

website:
  title: "Quarto Issues CMS"
  repo-url: https://github.com/yourname/quarto-issues-cms
  page-navigation: true
  navbar:
    left:
      - href: index.qmd
        text: Home
      - href: about.qmd
        text: About
      - href: posts/
        text: Posts
  sidebar:
    style: docked
    contents:
      - href: index.qmd
        text: Home
      - href: posts/
        text: All Posts
      - section: Categories
        contents:
          - href: posts/?category=blog
            text: Blog
          - href: posts/?category=tutorial
            text: Tutorials

format:
  html:
    theme: cosmo
    css: styles.css
    toc: true
    toc-depth: 2
```

- `posts/` をブログ記事ディレクトリとして扱い、`index.qmd` で一覧表示  
- サイドバーでカテゴリ別フィルタを提供（`posts/?category=...`）[Quarto](https://quarto.org/docs/websites/website-blog.html)

### 2.2 `index.qmd`（ホーム）のカスタマイズ

```yaml
---
title: "Quarto Issues CMS"
listing: posts
listing-type: grid
listing-sort: date desc
listing-fields: [title, date, description]
listing-max-entries: 10
---
```

- `listing-sort: date desc` で新しい順  
- `listing-max-entries` でページネーション  
- `listing-fields` で一覧に表示するフィールドを制御

### 2.3 `posts/_metadata.yml`（共通オプション）

```yaml
listing:
  type: grid
  sort: date desc
  fields: [title, date, description]
  max-entries: 10
```

`posts/` 配下の記事に共通の一覧設定を適用できます[Quarto](https://quarto.org/docs/websites/website-blog.html)。

---

## 3. GitHub Actions のブラッシュアップ

### 3.1 concurrency とキャッシュの活用

```yaml
name: Build Quarto Blog (Issues + Discussions)

on:
  push:
    branches: [main]
  issues:
    types: [opened, edited, labeled, unlabeled]
  discussion:
    types: [created, edited, labeled, unlabeled]

concurrency:
  group: pages
  cancel-in-progress: false

jobs:
  build:
    runs-on: ubuntu-latest

    steps:
      - uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: npm

      - name: Install dependencies
        run: npm ci

      - name: Cache Quarto
        uses: actions/cache@v4
        with:
          path: ~/.quarto
          key: ${{ runner.os }}-quarto-${{ hashFiles('_quarto.yml') }}
          restore-keys: |
            ${{ runner.os }}-quarto-

      - name: Generate posts from Issues and Discussions
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: node scripts/build-from-both.mjs

      - name: Setup Quarto
        uses: quarto-dev/quarto-actions/setup@v2

      - name: Render Quarto site
        run: quarto render

      - name: Upload artifact
        uses: actions/upload-pages-artifact@v3
        with:
          path: _site

  deploy:
    needs: build
    if: github.ref == 'refs/heads/main'
    permissions:
      pages: write
      id-token: write

    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}

    steps:
      - name: Deploy to GitHub Pages
        id: deployment
        uses: actions/deploy-pages@v4
```

- `concurrency` で同時実行を制御（`pages` グループ）  
- `actions/cache` で Quarto のバイナリ・パッケージをキャッシュ  
- `actions/setup-node` の `cache: npm` で `node_modules` をキャッシュ

### 3.2 ドラフト記事の扱い

- `draft: true` の記事は `quarto render --draft` で含めるか、CMS スクリプトでそもそも生成しない  
- GitHub ラベル `status:draft` と frontmatter `draft: true` を連動させる

---

## 4. Astro 版との差分をどう埋めるか

### 4.1 Content Collections 相当の型安全

Astro の `content.config.ts` のようなスキーマ検証は Quarto 単体では提供されていませんが、以下の方法で補えます。

1. **CMS スクリプト側で Zod などでバリデーション**（前述の `quartoPostSchema`）
2. **GitHub Actions で `quarto check` を実行**

```yaml
- name: Check Quarto project
  run: quarto check
```

`quarto check` はプロジェクトの整合性（リンク切れ、依存関係など）を確認します[Quarto](https://quarto.org/docs/projects/project-basics.html)。

### 4.2 UI/UX（neo brutalism スタイル）

Astro 版では neo brutalism スタイル（太いボーダー・シャドウ）を採用していましたが、Quarto でも CSS で同様のスタイルを実現できます。

**`styles.css`（例）**

```css
:root {
  --bg: #f7f4ec;
  --ink: #111111;
  --paper: #ffffff;
  --border: #111;
  --shadow: 5px 5px 0 #111;
}

body {
  background-color: var(--bg);
  color: var(--ink);
  font-family: system-ui, sans-serif;
}

.card {
  background: var(--paper);
  border: 3px solid var(--border);
  box-shadow: var(--shadow);
  padding: 1.5rem;
  transition: transform 0.1s ease, box-shadow 0.1s ease;
}

.card:hover {
  transform: translate(-2px, -2px);
  box-shadow: 7px 7px 0 var(--border);
}
```

Quarto のテーマ（`cosmo` など）をベースに、CSS 変数で neo brutalism を上書きできます。

---

## 5. まとめ：ブラッシュアップのポイント

1. **CMS スクリプト**  
   - frontmatter を Quarto 慣例（`date`, `categories`, `tags`, `description`, `draft`）に正規化  
   - `slug` はディレクトリ名として扱い、frontmatter には含めない  
   - GitHub 画像 URL をローカルパスに変換し、`public/assets/posts/` に保存

2. **Quarto 設定**  
   - `posts/` をブログ記事ディレクトリとして設定  
   - `_quarto.yml` で一覧表示・サイドバー・テーマをカスタマイズ  
   - `index.qmd` と `posts/_metadata.yml` で一覧の挙動を制御

3. **GitHub Actions**  
   - `quarto-actions/setup` で Quarto CLI をセットアップ  
   - `quarto render` で `_site/` を生成し、Pages にデプロイ  
   - concurrency とキャッシュでビルドを高速化  
   - `quarto check` でプロジェクトの整合性を確認

4. **Astro 版との差分補完**  
   - Zod などで CMS スクリプト側で frontmatter を型安全に  
   - CSS で neo brutalism スタイルを再現  
   - R/Python/Julia コード実行など Quarto 特有の機能を活かした記事設計

この構成にすることで、Astro 版と同等以上の CMS 機能を持ちつつ、Quarto の強み（コード実行・多様な出力形式・書籍・レポートなど）を活かしたサイトを構築できます。

もし「画像処理だけ詳しく」「R/Python コードを記事に埋め込む具体例」など、特定の部分をさらに掘り下げてほしい場合はお知らせください。

---


Quarto では、`.qmd` ファイル内に R や Python のコードブロックを記述し、`quarto render` で実行結果（図・表・テキスト）を HTML に埋め込むことができます[Quarto](https://quarto.org/docs/computations/)。

GitHub Issues / Discussions を CMS として使う場合も、Issue 本文にコードブロックを書いておけば、そのまま Quarto の `.qmd` に変換できます。

---

## 1. 基本的なコードブロックの書き方

### 1.1 R コードの例

**Issue 本文（Markdown）**

````markdown
以下は R でヒストグラムを描画する例です。

```{r}
#| label: fig-hist
#| fig-cap: "正規分布からのサンプルのヒストグラム"

set.seed(123)
x <- rnorm(1000)
hist(x, main = "Histogram of Normal Samples", col = "lightblue")
```
````

CMS スクリプトで `posts/histogram-demo/index.qmd` に変換されると、Quarto はこのコードを実行し、図を埋め込みます。

**生成される `.qmd`（イメージ）**

```yaml
---
title: "R でヒストグラムを描画する例"
date: 2026-08-02
categories: ["blog"]
tags: ["r", "visualization"]
description: "R コードを Quarto で実行し、ヒストグラムを生成するデモです。"
---
```

Markdown 本文（Issue 本文そのまま）

---

### 1.2 Python コードの例

**Issue 本文**

````markdown
以下は Python で散布図を描画する例です。

```{python}
#| label: fig-scatter
#| fig-cap: "ランダムな散布図"

import matplotlib.pyplot as plt
import numpy as np

np.random.seed(42)
x = np.random.randn(100)
y = np.random.randn(100)

plt.scatter(x, y, alpha=0.7)
plt.title("Scatter Plot")
plt.xlabel("x")
plt.ylabel("y")
plt.show()
```
````

Quarto は Python コードを実行し、`matplotlib` の図を HTML に埋め込みます[Quarto](https://quarto.org/docs/computations/python/)。

---

## 2. コードブロックのオプション（YAML 属性）

Quarto では `#|` で始まるコメント行で、コードブロックの挙動を制御できます。

### 2.1 よく使うオプション

```markdown
```{python}
#| label: fig-plot
#| fig-cap: "図のキャプション"
#| fig-alt: "図の代替テキスト"
#| fig-align: center
#| echo: false          # コードを表示しない
#| eval: true           # 実行する（デフォルト）
#| warning: false       # 警告を非表示
#| error: false         # エラーを非表示（エラー時は停止しない）
#| cache: true          # 結果をキャッシュ

import matplotlib.pyplot as plt
plt.plot([1, 2, 3], [4, 5, 1])
plt.show()
```
```

- `echo: false`：コードは実行するが、HTML には表示しない（結果だけ見せたい場合）  
- `eval: false`：コードを実行しない（参考コードとして載せる場合）  
- `cache: true`：同じコード・同じ入力なら再実行せずキャッシュを使う（重い処理向け）[Quarto](https://quarto.org/docs/computations/execution-options/)

### 2.2 セル出力の制御

```markdown
```{python}
#| output: false   # 標準出力・図・表を一切表示しない（副作用のみ実行）

import os
os.environ["MY_VAR"] = "value"
```
```

---

## 3. GitHub Issues CMS との組み合わせ例

### 3.1 Issue テンプレートにコード例を埋め込む

**`.github/ISSUE_TEMPLATE/blog-post.md`**

```markdown
---
title: "記事タイトル"
category: "blog"
tags: "r, python, tutorial"
excerpt: "記事の要約"
status: "published"
---

## 概要

この記事では、Quarto で R/Python コードを実行する例を示します。

## R の例

```{r}
#| label: fig-r-demo
#| fig-cap: "R のデモ図"

plot(1:10, 1:10, col = "red", pch = 16)
```

## Python の例

```{python}
#| label: fig-py-demo
#| fig-cap: "Python のデモ図"

import matplotlib.pyplot as plt
plt.plot([1, 2, 3], [4, 5, 1])
plt.show()
```

## まとめ

Quarto を使うと、Issue に書いたコードがそのまま実行されます。
```

この Issue が `status:published` で作成・編集されると、GitHub Actions が実行され、`posts/{slug}/index.qmd` が生成されます。  
`quarto render` で R/Python コードが実行され、図付きの HTML が `_site/` に出力されます。

---

## 4. 実行環境の設定（`_quarto.yml`）

### 4.1 Python カーネルの指定

```yaml
# _quarto.yml
project:
  type: website

execute:
  execute-dir: project
  freeze: auto

  python:
    kernel: python3   # 使用する Python カーネル名
```

- `freeze: auto`：計算結果をキャッシュし、変更がない限り再実行しない[Quarto](https://quarto.org/docs/computations/freeze/)

### 4.2 R の設定

```yaml
execute:
  execute-dir: project
  freeze: auto

  r:
    warning: false
    error: false
```

---

## 5. 実用的なユースケース例

### 5.1 データ分析記事（Python）

**Issue 本文**

````markdown
## データの読み込み

```{python}
#| label: load-data
#| echo: false

import pandas as pd
df = pd.read_csv("https://raw.githubusercontent.com/mwaskom/seaborn-data/master/tips.csv")
```

## 要約統計量

```{python}
#| label: summary-stats
#| echo: true

df.describe()
```

## 可視化

```{python}
#| label: fig-tips
#| fig-cap: "チップのヒストグラム"

import seaborn as sns
sns.histplot(df["tip"], kde=True)
```
````

- `echo: false` でデータ読み込み部分は非表示  
- `echo: true` で要約統計量のコードと結果を両方表示  
- 図は自動的に HTML に埋め込まれる

### 5.2 R での統計モデリング

````markdown
## 線形回帰モデル

```{r}
#| label: fit-model
#| echo: true

data(mtcars)
model <- lm(mpg ~ wt + hp, data = mtcars)
summary(model)
```

## 残差プロット

```{r}
#| label: fig-resid
#| fig-cap: "残差プロット"

plot(model, which = 1)
```
````

---

## 6. 注意点

1. **GitHub Actions 上の実行環境**  
   - R や Python のランタイム、必要なパッケージがインストールされている必要があります。  
   - `setup-r` / `setup-python` アクションや、`requirements.txt` / `renv` などで依存関係を管理します。

2. **計算時間・リソース**  
   - 重い計算は `cache: true` や `freeze: auto` でキャッシュし、再ビルド時間を短縮します。

3. **エラーハンドリング**  
   - `error: false` にするとエラーでもビルドは続行されますが、記事として不整合になる可能性があります。  
   - 通常は `error: true`（デフォルト）のまま、コードを正しく保つことを推奨します。

---

## 7. まとめ

- Quarto の `.qmd` に `{r}` や `{python}` コードブロックを書くだけで、R/Python コードを実行し、結果を HTML に埋め込めます。  
- GitHub Issues / Discussions を CMS として使う場合も、Issue 本文にそのままコードブロックを記述すれば、CMS スクリプトが `.qmd` に変換し、`quarto render` で実行されます。  
- `#|` オプションで「コード非表示」「キャッシュ」「エラー処理」などを細かく制御できます。

もし「特定のパッケージ（例：`plotly` でインタラクティブな図を埋め込む）」や「R/Python 混在の記事」など、さらに具体的なユースケースがあれば、その例もご説明できます。

---
