import {
  CMS_LABEL,
  applyImageLocalization,
  buildExcerpt,
  cleanPostsDir,
  ghFetch,
  ghGraphql,
  parseQuartoPost,
  requireEnv,
  writeQuartoPost,
} from "./lib/common.mjs";

const ORG_REPO = requireEnv("REPO");
const token = requireEnv("GITHUB_TOKEN");

const [owner, repo] = ORG_REPO.split("/");
if (!owner || !repo) throw new Error("Invalid REPO. Expected owner/name.");

const DISCUSSIONS_QUERY = `
  query($owner: String!, $repo: String!, $cursor: String) {
    repository(owner: $owner, name: $repo) {
      discussions(first: 100, after: $cursor) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          number
          body
          labels(first: 20) {
            nodes {
              name
            }
          }
        }
      }
    }
  }
`;

function isPublished(labels) {
  return (labels ?? []).some((label) => label.name === CMS_LABEL);
}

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

async function fetchDiscussions() {
  const all = [];
  let cursor = null;
  let hasNextPage = true;

  while (hasNextPage) {
    const data = await ghGraphql(DISCUSSIONS_QUERY, { owner, repo, cursor }, token);
    const discussions = data.data.repository.discussions;
    if (!discussions) throw new Error("Discussions is not enabled on this repository.");
    all.push(...(discussions.nodes || []));
    hasNextPage = discussions.pageInfo.hasNextPage;
    cursor = discussions.pageInfo.endCursor;
  }

  return all.filter((discussion) => isPublished(discussion.labels?.nodes));
}

async function main() {
  const issues = await fetchIssues();
  const discussions = await fetchDiscussions();

  cleanPostsDir();

  const written = new Set();
  let issuesCount = 0;
  let discussionsCount = 0;
  let skipped = 0;
  let failed = 0;

  for (const issue of issues) {
    try {
      const parsed = parseQuartoPost(issue.body);
      if (written.has(parsed.slug)) {
        skipped++;
        continue;
      }
      const localized = await applyImageLocalization(parsed);
      const description = buildExcerpt(localized.description, localized.markdownContent);
      writeQuartoPost({ ...localized, description });
      written.add(parsed.slug);
      issuesCount++;
      console.log(`Generated (Issues): ${parsed.slug}`);
    } catch (e) {
      failed++;
      console.error(`[skip] Issue #${issue.number} ${issue.title || ""}: ${e.message}`);
    }
  }

  for (const discussion of discussions) {
    try {
      const parsed = parseQuartoPost(discussion.body);
      if (written.has(parsed.slug)) {
        skipped++;
        continue;
      }
      const localized = await applyImageLocalization(parsed);
      const description = buildExcerpt(localized.description, localized.markdownContent);
      writeQuartoPost({ ...localized, description, discussionId: discussion.number });
      written.add(parsed.slug);
      discussionsCount++;
      console.log(`Generated (Discussions): ${parsed.slug}`);
    } catch (e) {
      failed++;
      console.error(`[skip] Discussion #${discussion.number}: ${e.message}`);
    }
  }

  console.log(
    `Done. Issues: ${issuesCount}, Discussions: ${discussionsCount}, skipped (duplicate slug): ${skipped}, failed: ${failed}.`,
  );
  if (failed > 0 && written.size === 0 && (issues.length > 0 || discussions.length > 0)) {
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
