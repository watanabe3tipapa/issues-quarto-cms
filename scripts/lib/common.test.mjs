import test from "node:test";
import assert from "node:assert/strict";
import { parseQuartoPost, buildExcerpt, sanitizeSlug, writeQuartoPost } from "./common.mjs";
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
