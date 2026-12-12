import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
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

// --- 画像ローカル化 -------------------------------------------------------
// ビルド時（generate 時）に記事本文の画像を posts/{slug}/assets/ へ保存し、
// 参照を assets/<file> の相対パスに書き換える。生成物は .gitignore 対象。
// 環境変数 LOCALIZE_IMAGES: 未指定/"github"（既定, GitHub添付のみ）/
//   "all"（全 http(s) 画像）/ "false"（無効）。ダウンロード失敗時は元のURLを残す。
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const IMAGE_FETCH_TIMEOUT_MS = 15000;

const CONTENT_TYPE_EXT = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/svg+xml": ".svg",
  "image/avif": ".avif",
  "image/bmp": ".bmp",
  "image/x-icon": ".ico",
  "image/vnd.microsoft.icon": ".ico",
};

export function localizeImagesMode(env = process.env) {
  const v = String(env.LOCALIZE_IMAGES ?? "").trim().toLowerCase();
  if (["false", "0", "off", "no"].includes(v)) return "off";
  if (v === "all") return "all";
  return "github";
}

export function isLocalizableImageUrl(rawUrl, mode = "github") {
  if (mode === "off") return false;
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (mode === "all") return !isPrivateHost(url.hostname);
  const host = url.hostname.toLowerCase();
  if (host === "user-images.githubusercontent.com") return true;
  if (host === "github.com") {
    return (
      url.pathname.startsWith("/user-attachments/") ||
      /^\/[^/]+\/[^/]+\/assets\//.test(url.pathname)
    );
  }
  return false;
}

function isPrivateHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (h === "::1" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd")) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\./.exec(h);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)) return true;
    if (a === 169 && b === 254) return true;
  }
  return false;
}

function shortHash(s) {
  return createHash("sha256").update(s).digest("hex").slice(0, 8);
}

function imageFilename(rawUrl, contentType, taken) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    url = null;
  }
  let base = "";
  if (url) {
    const parts = url.pathname.split("/").filter(Boolean);
    const last = parts[parts.length - 1] ?? "";
    try {
      base = decodeURIComponent(last);
    } catch {
      base = last;
    }
  }
  base = base.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^\.+/, "");
  if (!base || base === "-" || !/[A-Za-z0-9]/.test(base)) base = "";
  const ct = String(contentType ?? "").split(";")[0].trim().toLowerCase();
  const extFromType = CONTENT_TYPE_EXT[ct] ?? "";
  if (!base) base = `image-${shortHash(rawUrl)}`;
  if (!path.extname(base) && extFromType) base += extFromType;
  if (taken.has(base)) {
    const ext = path.extname(base);
    const stem = ext ? base.slice(0, -ext.length) : base;
    base = `${stem}-${shortHash(rawUrl)}${ext}`;
  }
  taken.add(base);
  return base;
}

// フェンスコードブロック（``` / ~~~）の中は書き換え・収集の対象外にする。
function splitFencedSegments(markdown) {
  const lines = String(markdown).split("\n");
  const segments = [];
  let code = false;
  let fenceChar = "";
  let fenceLen = 0;
  let buf = [];
  const flush = () => {
    if (buf.length) segments.push({ code, text: buf.join("\n") });
    buf = [];
  };
  for (const line of lines) {
    const m = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!code && m) {
      flush();
      code = true;
      fenceChar = m[1][0];
      fenceLen = m[1].length;
      buf = [line];
    } else if (code && m && m[1][0] === fenceChar && m[1].length >= fenceLen && m[2].trim() === "") {
      buf.push(line);
      flush();
      code = false;
      fenceChar = "";
      fenceLen = 0;
    } else {
      buf.push(line);
    }
  }
  flush();
  return segments;
}

const MD_IMAGE_ANGLE_RE = /!\[[^\]]*\]\(\s*<([^>\s]+)>/g;
const MD_IMAGE_PLAIN_RE = /!\[[^\]]*\]\(\s*([^\s)<][^\s)]*)/g;
const REF_DEF_RE = /^[ \t]{0,3}\[[^\]]+\]:[ \t]*(?:<([^>\s]+)>|(\S+))/gm;
const HTML_IMG_RE = /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi;

function collectImageUrls(text) {
  const urls = [];
  const seen = new Set();
  const push = (u) => {
    if (u && !seen.has(u)) {
      seen.add(u);
      urls.push(u);
    }
  };
  for (const m of text.matchAll(MD_IMAGE_ANGLE_RE)) push(m[1]);
  for (const m of text.matchAll(MD_IMAGE_PLAIN_RE)) push(m[1]);
  for (const m of text.matchAll(REF_DEF_RE)) push(m[1] ?? m[2]);
  for (const m of text.matchAll(HTML_IMG_RE)) push(m[1] ?? m[2] ?? m[3]);
  return urls;
}

function rewriteImageUrls(text, replacements) {
  if (replacements.size === 0) return text;
  const rel = (u) => replacements.get(u);
  text = text.replace(/(!\[[^\]]*\]\(\s*)<([^>\s]+)>/g, (m, p1, u) =>
    rel(u) ? `${p1}<${rel(u)}>` : m,
  );
  text = text.replace(/(!\[[^\]]*\]\(\s*)([^\s)<][^\s)]*)/g, (m, p1, u) =>
    rel(u) ? `${p1}${rel(u)}` : m,
  );
  text = text.replace(
    /^([ \t]{0,3}\[[^\]]+\]:[ \t]*)(?:<([^>\s]+)>|(\S+))/gm,
    (m, p1, angle, plain) => {
      const u = angle ?? plain;
      if (!rel(u)) return m;
      return angle ? `${p1}<${rel(u)}>` : `${p1}${rel(u)}`;
    },
  );
  text = text.replace(
    /(<img\b[^>]*?\bsrc\s*=\s*)(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi,
    (m, p1, dq, sq, bare) => {
      const u = dq ?? sq ?? bare;
      if (!rel(u)) return m;
      if (dq !== undefined) return `${p1}"${rel(u)}"`;
      if (sq !== undefined) return `${p1}'${rel(u)}'`;
      return `${p1}${rel(u)}`;
    },
  );
  return text;
}

export async function localizeImagesInMarkdown(markdown, slug, opts = {}) {
  const mode = opts.mode ?? localizeImagesMode(opts.env ?? process.env);
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? IMAGE_FETCH_TIMEOUT_MS;
  const maxBytes = opts.maxBytes ?? MAX_IMAGE_BYTES;
  const assetsDir = opts.assetsDir ?? path.join(POSTS_OUT_DIR, slug, "assets");
  const source = String(markdown ?? "");
  if (mode === "off") return { markdown: source, downloaded: [], failed: [] };

  const segments = splitFencedSegments(source);
  const urls = [];
  const seen = new Set();
  for (const seg of segments) {
    if (seg.code) continue;
    for (const u of collectImageUrls(seg.text)) {
      if (!seen.has(u) && isLocalizableImageUrl(u, mode)) {
        seen.add(u);
        urls.push(u);
      }
    }
  }
  if (urls.length === 0) return { markdown: source, downloaded: [], failed: [] };

  const taken = new Set();
  const replacements = new Map();
  const downloaded = [];
  const failed = [];

  for (const url of urls) {
    try {
      const res = await fetchImpl(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const contentType = res.headers?.get?.("content-type") ?? "";
      const ct = String(contentType).split(";")[0].trim().toLowerCase();
      if (ct && !ct.startsWith("image/") && ct !== "application/octet-stream") {
        throw new Error(`non-image content-type: ${ct}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length === 0) throw new Error("empty response");
      if (buf.length > maxBytes) throw new Error(`image too large: ${buf.length} bytes`);
      const filename = imageFilename(url, contentType, taken);
      fs.mkdirSync(assetsDir, { recursive: true });
      fs.writeFileSync(path.join(assetsDir, filename), buf);
      replacements.set(url, `assets/${filename}`);
      downloaded.push({ url, filename });
    } catch (e) {
      failed.push({ url, error: e.message });
    }
  }

  const rewritten = segments
    .map((seg) => (seg.code ? seg.text : rewriteImageUrls(seg.text, replacements)))
    .join("\n");
  return { markdown: rewritten, downloaded, failed };
}

// build-from-*.mjs 共通: post の本文画像をローカル化して post を返す。
export async function applyImageLocalization(post, opts = {}) {
  const mode = opts.mode ?? localizeImagesMode(opts.env ?? process.env);
  if (mode === "off") return post;
  const { markdown, downloaded, failed } = await localizeImagesInMarkdown(
    post.markdownContent,
    post.slug,
    { ...opts, mode },
  );
  for (const d of downloaded) {
    console.log(`Localized image: ${post.slug} -> assets/${d.filename}`);
  }
  for (const f of failed) {
    console.error(`[warn] Image download failed (${post.slug}): ${f.url} (${f.error}); keeping original URL`);
  }
  return { ...post, markdownContent: markdown };
}
