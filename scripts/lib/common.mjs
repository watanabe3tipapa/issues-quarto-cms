import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";

export const POSTS_OUT_DIR = path.join("posts");
export const CMS_LABEL = "status:published";

// posts/ 直下の静的ファイル（CMS スクリプトが消してはいけないもの）
export const PRESERVED_FILES = ["_metadata.yml", "index.qmd"];

export function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name} env var.`);
  return value;
}

export async function ghFetch(url, token) {
  const res = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`GitHub API error ${res.status}: ${text}`);
  }
  return res.json();
}

export async function ghGraphql(query, variables, token) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, variables }),
  });
  const data = await res.json();
  if (!res.ok || data.errors) {
    throw new Error(`GitHub GraphQL error: ${JSON.stringify(data)}`);
  }
  return data;
}

// posts/ のサブディレクトリ（生成記事）だけを削除し、静的ファイルは温存する。
export function cleanPostsDir() {
  if (!fs.existsSync(POSTS_OUT_DIR)) {
    fs.mkdirSync(POSTS_OUT_DIR, { recursive: true });
    return;
  }
  for (const entry of fs.readdirSync(POSTS_OUT_DIR, { withFileTypes: true })) {
    if (entry.isDirectory() && !PRESERVED_FILES.includes(entry.name)) {
      fs.rmSync(path.join(POSTS_OUT_DIR, entry.name), {
        recursive: true,
        force: true,
      });
    }
  }
}

function toDateString(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return value;
}

// slug をディレクトリ名として安全な形に正規化する（パストラバーサル等を防ぐ）。
export function sanitizeSlug(slug) {
  if (typeof slug !== "string") return "";
  return slug
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

export function parseQuartoPost(body) {
  const parsed = matter(body ?? "");
  const data = parsed.data ?? {};
  const markdownContent = parsed.content ?? "";

  const slug = sanitizeSlug(data.slug);
  const title = data.title;
  const date = toDateString(data.publishedAt ?? data.date);
  if (!slug) throw new Error("Post missing frontmatter field: slug");
  if (!title) throw new Error("Post missing frontmatter field: title");
  if (!date) throw new Error("Post missing frontmatter field: publishedAt");

  const tags = Array.isArray(data.tags) ? data.tags : data.tags ? [data.tags] : [];
  const category = data.category;
  const categories = category ? [category] : [];
  const description = data.excerpt ?? data.description;
  const discussionId = data.discussionId;

  return {
    slug,
    title,
    date,
    categories,
    tags,
    description,
    discussionId,
    markdownContent,
  };
}

function firstParagraph(text) {
  const cleaned = (text || "").replace(/\r/g, "");
  const lines = cleaned
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return "";
  return lines.slice(0, 3).join(" ").slice(0, 160);
}

export function buildExcerpt(description, markdownContent) {
  if (description) return description;
  return firstParagraph(markdownContent)
    .replace(/[#>*_`~\[\]\(\)-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

export function writeQuartoPost(post) {
  const frontmatter = {
    title: post.title,
    date: new Date(`${post.date}T00:00:00Z`),
    categories: post.categories,
    tags: post.tags,
  };
  if (post.description) frontmatter.description = post.description;
  if (post.discussionId !== undefined) frontmatter.discussionId = post.discussionId;

  // date を YYYY-MM-DD の素のスカラーとして出力する（js-yaml が日付文字列を引用符で囲むのを防ぐ）
  const doc = matter
    .stringify(post.markdownContent, frontmatter)
    .replace(/^date: \d{4}-\d{2}-\d{2}T00:00:00\.000Z$/m, `date: ${post.date}`);
  const outDir = path.join(POSTS_OUT_DIR, post.slug);
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "index.qmd");
  fs.writeFileSync(outPath, doc, "utf8");
}
