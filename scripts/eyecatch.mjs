#!/usr/bin/env node
// eyecatch.mjs
// post-render: charts の無い記事へ、タイトル入りの SVG アイキャッチ（cover.svg）を自動生成し、
// frontmatter に image: cover.svg を注入する。生成済み figure のある記事（チャート記事）は
// Quarto が自動で先頭図をサムネイル表示するため、スキップする。
//
// 使い方（build.yml 内、`quarto render` の直後）:
//   node scripts/eyecatch.mjs
//   quarto render index.qmd posts/index.qmd   # カード表示を更新（数秒）
import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";

const POSTS_DIR = "posts";
// render 後に図版（figure 等）が出力されるディレクトリ。Quarto はここから先頭図を自動サムネイルに使う。
const OUTPUT_DIR = process.env.QUARTO_OUTPUT_DIR || "_site";

const PALETTES = [
  { bg: "#f5f1e8", accent: "#ff5d5d", ink: "#141414", soft: "#ffe45e" },
  { bg: "#dce8f7", accent: "#2b7de9", ink: "#0b2440", soft: "#ffcf5c" },
  { bg: "#fdeacc", accent: "#ff8a00", ink: "#3a2a00", soft: "#7cd9b0" },
  { bg: "#e4f2e9", accent: "#0b6848", ink: "#092920", soft: "#ffd166" },
  { bg: "#efe9f7", accent: "#7c3aed", ink: "#2a0f4d", soft: "#f8c96c" },
  { bg: "#f7e9ef", accent: "#d63384", ink: "#4a0d2c", soft: "#9ef01a" },
];

function hashString(s) {
  let h = 2166136261;
  for (const ch of s) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// mulberry32: slug から決定的な乱数列（モチーフ配置のシード）
function prng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isCjk(ch) {
  return /[^\x00-\x7F]/.test(ch);
}

// 半角混じりの行幅を概算して折り返す。CJK=1.0 文字幅、ASCII=0.58 文字幅。
// ASCII の語（"Quarto" や ".qmd" など）は途中で分割しないよう、トークン単位で詰める。
function wrapTitle(title, fontSize, maxWidth, maxLines) {
  const unit = fontSize;
  const w = (ch) => (isCjk(ch) ? unit * 1.02 : unit * 0.6);
  const wToken = (tok) => tok.split("").reduce((a, ch) => a + w(ch), 0);

  const tokens = [];
  let cur = "";
  for (const ch of title) {
    if (isCjk(ch)) {
      if (cur) tokens.push(cur);
      cur = "";
      tokens.push(ch);
    } else if (ch === " ") {
      if (cur) tokens.push(cur);
      cur = "";
      tokens.push(" ");
    } else if (cur === "" || isCjk(cur)) {
      cur = ch;
    } else {
      cur += ch;
    }
  }
  if (cur) tokens.push(cur);
  if (!tokens.length) tokens.push(title);

  const lines = [];
  let line = "";
  let lineW = 0;
  let overflow = false;

  for (const token of tokens) {
    let tokW = wToken(token);
    if (tokW > maxWidth) {
      // 1 トークンが幅を超える長い語は文字単位で強制分割
      for (const ch of token) {
        if (line && lineW + w(ch) > maxWidth) {
          lines.push(line);
          line = ch;
          lineW = w(ch);
        } else {
          line += ch;
          lineW += w(ch);
        }
        if (lines.length === maxLines) {
          overflow = true;
          break;
        }
      }
      if (overflow) break;
      continue;
    }
    if (line && lineW + tokW > maxWidth) {
      lines.push(line);
      line = token;
      lineW = tokW;
    } else {
      line += token;
      lineW += tokW;
    }
    if (lines.length === maxLines) {
      overflow = true;
      break;
    }
  }
  if (lines.length < maxLines && line) lines.push(line);

  if (overflow && lines.length === maxLines) {
    lines[maxLines - 1] = line.trimEnd().replace(/.$/, "") + "…";
  }
  return lines.slice(0, maxLines);
}

function escapeXml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function coverSvg({ slug, title }) {
  const h = hashString(slug);
  const p = PALETTES[h % PALETTES.length];
  const rnd = prng(h);
  const fontSize = 56;
  const lines = wrapTitle(title, fontSize, 950, 3);

  // logo 初版（OKF 風の箱）を左上に
  const blockSize = 44;
  const blockX = 90;
  const blockY = 92;

  const tspans = lines
    .map((line, i) => {
      const y = 268 + i * (fontSize + 10);
      return `  <tspan x="140" y="${y}">${escapeXml(line)}</tspan>`;
    })
    .join("\n");
  const titleHeight = lines.length * (fontSize + 10);
  const labelY = 268 + titleHeight + 60;

  const shapes = [];
  // 右上の大きな円（タイトル領域 x<=1090 / バンド y=590 と重ならない範囲に収める）
  shapes.push(`<circle cx="${950 + rnd() * 140}" cy="${60 + rnd() * 60}" r="${70 + rnd() * 40}" fill="${p.accent}"/>`);
  // 右下の空き領域（x>950, y 460〜560）に小さなモチーフを整列配置。
  // タイトル（y<=400）・slug ラベル（左寄り・y=568）・バンド（y=590）と重ならない。
  const spots = [
    { x: 985, y: 470 },
    { x: 1070, y: 506 },
    { x: 1142, y: 540 },
  ];
  const motifKinds = [
    (x, y, s, c) => `<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="${c}"/>`,
    (x, y, s, c) =>
      `<path d="M ${x} ${y} h ${s} v ${s} h -${s} z M ${x} ${y} l ${s} ${s} M ${x + s} ${y} l -${s} ${s}" stroke="${c}" stroke-width="9" fill="none"/>`,
    (x, y, s, c) => `<circle cx="${x}" cy="${y}" r="${s / 2}" fill="${c}"/>`,
  ];
  spots.forEach((spot, i) => {
    const size = 28 + rnd() * 14;
    const color = i === 1 ? p.soft : p.accent;
    shapes.push(motifKinds[i](spot.x + (rnd() * 8 - 4), spot.y + (rnd() * 8 - 4), size, color));
  });
  // 下部の斜線バンド
  const bandY = 590;
  let band = "";
  for (let x = -120; x < 1300; x += 90) {
    band += `<path d="M ${x} ${bandY + 40} L ${x + 140} ${bandY} " stroke="${p.ink}" stroke-width="10"/>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="${p.bg}"/>
  <rect x="${blockX}" y="${blockY}" width="${blockSize}" height="${blockSize}" fill="${p.ink}"/>
  <rect x="${blockX + blockSize - 16}" y="${blockY - 16}" width="${blockSize}" height="${blockSize}" fill="${p.accent}"/>
  ${shapes.join("\n  ")}
  <text x="140" y="568" font-family="'Helvetica Neue',Helvetica,Arial,'Hiragino Sans',sans-serif" font-size="20" font-weight="700" fill="${p.accent}" letter-spacing="2">${escapeXml(slug.toUpperCase())}</text>
  <text x="140" y="${labelY}" font-family="'Helvetica Neue',Helvetica,Arial,'Hiragino Sans',sans-serif" font-size="${fontSize}" font-weight="800" fill="${p.ink}">
${tspans}
  </text>
  ${band}
</svg>
`;
}

function hasGeneratedFigures(slug) {
  // render された出力（OUTPUT_DIR/posts/{slug}/index_files/）を確認する。
  // ソースの posts/{slug}/ には図版は生成されない。
  const figDir = path.join(OUTPUT_DIR, POSTS_DIR, slug, "index_files");
  if (!fs.existsSync(figDir)) return false;
  const walk = (dir) => {
    let found = false;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (found) break;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) found = walk(full);
      else if (/\.(png|jpe?g|gif|svg)$/i.test(entry.name)) found = true;
    }
    return found;
  };
  return walk(figDir);
}

function injectImage(qmdPath) {
  let content = fs.readFileSync(qmdPath, "utf8");
  if (/^image:\s*/m.test(content)) return false;
  const m = /^---\r?\n/.exec(content);
  if (!m) return false;
  content = content.slice(0, m[0].length) + "image: cover.svg\n" + content.slice(m[0].length);
  fs.writeFileSync(qmdPath, content, "utf8");
  return true;
}

function main() {
  if (!fs.existsSync(POSTS_DIR)) {
    console.log("No posts directory. Nothing to do.");
    return;
  }

  let generated = 0;
  let skippedFigure = 0;
  let skippedImage = 0;

  for (const entry of fs.readdirSync(POSTS_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const postDir = path.join(POSTS_DIR, entry.name);
    const qmdPath = path.join(postDir, "index.qmd");
    if (!fs.existsSync(qmdPath)) continue;

    if (hasGeneratedFigures(entry.name)) {
      skippedFigure++;
      continue;
    }
    if (/^image:\s*/m.test(fs.readFileSync(qmdPath, "utf8"))) {
      skippedImage++;
      continue;
    }

    const parsed = matter(fs.readFileSync(qmdPath, "utf8"));
    const title = parsed.data.title || entry.name;
    const svg = coverSvg({ slug: entry.name, title: String(title) });
    fs.writeFileSync(path.join(postDir, "cover.svg"), svg, "utf8");
    injectImage(qmdPath);
    // _site/ にもコピーする。ターゲット render は記事本体を再レンダーしないため、
    // 後続の `quarto render index.qmd posts/index.qmd` で card.src が指す実体を保証する。
    if (fs.existsSync(OUTPUT_DIR)) {
      const outPostDir = path.join(OUTPUT_DIR, POSTS_DIR, entry.name);
      fs.mkdirSync(outPostDir, { recursive: true });
      fs.copyFileSync(path.join(postDir, "cover.svg"), path.join(outPostDir, "cover.svg"));
    }
    generated++;
    console.log(`Eye-catch: ${entry.name} (${String(title)})`);
  }

  console.log(
    `Done. generated: ${generated}, skipped (has figure): ${skippedFigure}, skipped (has image): ${skippedImage}.`,
  );
}

main();