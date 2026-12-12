import {
  CMS_LABEL,
  applyImageLocalization,
  buildExcerpt,
  cleanPostsDir,
  ghFetch,
  parseQuartoPost,
  requireEnv,
  writeQuartoPost,
} from "./lib/common.mjs";

const ORG_REPO = requireEnv("REPO");
const token = requireEnv("GITHUB_TOKEN");

async function fetchIssues() {
  const all = [];
  for (let page = 1; page <= 10; page++) {
    const q = `repo:${ORG_REPO} label:"${CMS_LABEL}" is:issue`;
    const url = `https://api.github.com/search/issues?q=${encodeURIComponent(q)}&per_page=100&page=${page}`;
    const data = await ghFetch(url, token);
    const items = (data.items || []).filter((issue) => !issue.pull_request);
    all.push(...items);
    if (items.length < 100) break;
  }
  return all;
}

async function main() {
  const issues = await fetchIssues();

  cleanPostsDir();

  let generated = 0;
  let failed = 0;

  for (const issue of issues) {
    try {
      const parsed = parseQuartoPost(issue.body);
      const localized = await applyImageLocalization(parsed);
      const description = buildExcerpt(localized.description, localized.markdownContent);
      writeQuartoPost({ ...localized, description });
      generated++;
      console.log(`Generated: ${parsed.slug}`);
    } catch (e) {
      failed++;
      console.error(`[skip] Issue #${issue.number} ${issue.title || ""}: ${e.message}`);
    }
  }

  console.log(`Done. ${generated} posts from Issues (${failed} skipped).`);
  if (failed > 0 && generated === 0 && issues.length > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
