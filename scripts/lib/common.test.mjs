import test from "node:test";
import assert from "node:assert/strict";
import {
  parseQuartoPost,
  buildExcerpt,
  sanitizeSlug,
  writeQuartoPost,
  localizeImagesMode,
  isLocalizableImageUrl,
  localizeImagesInMarkdown,
} from "./common.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("parseQuartoPost converts Astro frontmatter to Quarto fields", () => {
  const body = `---
slug: my-first-post
title: My First Post
publishedAt: 2026-08-01
tags: [quarto, github-pages]
excerpt: 短い説明
category: blog
---

# Hello

本文です。
`;

  const post = parseQuartoPost(body);

  assert.equal(post.slug, "my-first-post");
  assert.equal(post.title, "My First Post");
  assert.equal(post.date, "2026-08-01");
  assert.deepEqual(post.tags, ["quarto", "github-pages"]);
  assert.deepEqual(post.categories, ["blog"]);
  assert.equal(post.description, "短い説明");
});

test("parseQuartoPost throws when required fields are missing", () => {
  const body = `---
title: No Slug
---

本文です。
`;

  assert.throws(() => parseQuartoPost(body), /slug/);
});

test("sanitizeSlug normalizes unsafe slugs", () => {
  assert.equal(sanitizeSlug("My First Post!"), "my-first-post");
  assert.equal(sanitizeSlug("  Hello   World  "), "hello-world");
  assert.equal(sanitizeSlug("../etc/passwd"), "etc-passwd");
  assert.equal(sanitizeSlug("----"), "");
  assert.equal(sanitizeSlug(undefined), "");
  assert.equal(sanitizeSlug("a".repeat(200)), "a".repeat(100));
});

test("buildExcerpt falls back to first paragraph", () => {
  const md = "# Title\n\nThis is the **first** paragraph that is used for the excerpt.";
  const excerpt = buildExcerpt("", md);
  assert.ok(excerpt.length > 0);
  assert.ok(excerpt.length <= 160);
});

test("localizeImagesMode resolves env values (default github)", () => {
  assert.equal(localizeImagesMode({}), "github");
  assert.equal(localizeImagesMode({ LOCALIZE_IMAGES: "true" }), "github");
  assert.equal(localizeImagesMode({ LOCALIZE_IMAGES: "all" }), "all");
  assert.equal(localizeImagesMode({ LOCALIZE_IMAGES: "false" }), "off");
  assert.equal(localizeImagesMode({ LOCALIZE_IMAGES: "0" }), "off");
});

test("isLocalizableImageUrl targets GitHub attachment hosts by default", () => {
  assert.equal(isLocalizableImageUrl("https://user-images.githubusercontent.com/1/abc.png", "github"), true);
  assert.equal(isLocalizableImageUrl("https://github.com/user-attachments/assets/uuid", "github"), true);
  assert.equal(isLocalizableImageUrl("https://example.com/a.png", "github"), false);
  assert.equal(isLocalizableImageUrl("https://example.com/a.png", "all"), true);
  assert.equal(isLocalizableImageUrl("http://127.0.0.1/a.png", "all"), false);
  assert.equal(isLocalizableImageUrl("assets/a.png", "all"), false);
  assert.equal(isLocalizableImageUrl("https://example.com/a.png", "off"), false);
});

function fakeFetch(files) {
  return async (url) => {
    const hit = files.get(url);
    if (!hit) return { ok: false, status: 404, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) };
    return {
      ok: true,
      status: 200,
      headers: { get: (n) => (n.toLowerCase() === "content-type" ? hit.type : null) },
      arrayBuffer: async () => new Uint8Array(hit.bytes).buffer,
    };
  };
}

test("localizeImagesInMarkdown downloads GitHub images and rewrites refs, skipping code fences", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "quarto-cms-img-"));
  const assetsDir = path.join(tmp, "assets");
  const mdUrl = "https://user-images.githubusercontent.com/1/chart.png";
  const htmlUrl = "https://github.com/user-attachments/assets/abc-123";
  const otherUrl = "https://example.com/external.png";
  const fetchImpl = fakeFetch(new Map([
    [mdUrl, { type: "image/png", bytes: [1, 2, 3] }],
    [htmlUrl, { type: "image/jpeg", bytes: [4, 5] }],
  ]));
  const md = [
    `![chart](${mdUrl} "t")`,
    `<img src="${htmlUrl}" alt="x">`,
    `![ext](${otherUrl})`,
    "```markdown",
    `![sample](${mdUrl})`,
    "```",
    "",
  ].join("\n");
  try {
    const out = await localizeImagesInMarkdown(md, "post", { mode: "github", fetchImpl, assetsDir });
    assert.match(out.markdown, /!\[chart\]\(assets\/chart\.png "t"\)/);
    assert.match(out.markdown, /<img src="assets\/abc-123\.jpg" alt="x">/);
    assert.ok(out.markdown.includes(otherUrl));
    // コードフェンス内はそのまま
    assert.ok(out.markdown.includes(`![sample](${mdUrl})`));
    assert.equal(out.downloaded.length, 2);
    assert.equal(out.failed.length, 0);
    assert.deepEqual(fs.readFileSync(path.join(assetsDir, "chart.png")), Buffer.from([1, 2, 3]));
    assert.deepEqual(fs.readFileSync(path.join(assetsDir, "abc-123.jpg")), Buffer.from([4, 5]));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("localizeImagesInMarkdown keeps original URL on failure and respects off mode", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "quarto-cms-img-"));
  const url = "https://user-images.githubusercontent.com/1/gone.png";
  const md = `![x](${url})`;
  try {
    const failed = await localizeImagesInMarkdown(md, "p", {
      mode: "github",
      fetchImpl: fakeFetch(new Map()),
      assetsDir: path.join(tmp, "assets"),
    });
    assert.ok(failed.markdown.includes(url));
    assert.equal(failed.downloaded.length, 0);
    assert.equal(failed.failed.length, 1);
    assert.equal(failed.failed[0].url, url);

    const off = await localizeImagesInMarkdown(md, "p", {
      mode: "off",
      fetchImpl: async () => { throw new Error("should not be called"); },
      assetsDir: path.join(tmp, "assets"),
    });
    assert.equal(off.markdown, md);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("writeQuartoPost writes posts/{slug}/index.qmd", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "quarto-cms-"));
  const original = process.cwd();
  process.chdir(tmp);
  try {
    writeQuartoPost({
      slug: "hello",
      title: "Hello",
      date: "2026-08-01",
      categories: ["blog"],
      tags: ["test"],
      description: "desc",
      draft: false,
      markdownContent: "# Hello\n\nBody.",
    });
    const out = fs.readFileSync(path.join("posts", "hello", "index.qmd"), "utf8");
    assert.match(out, /^---/);
    assert.match(out, /title: Hello/);
    assert.match(out, /date: 2026-08-01/);
    assert.match(out, /# Hello/);
  } finally {
    process.chdir(original);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
