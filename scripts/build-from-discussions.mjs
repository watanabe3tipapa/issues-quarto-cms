import {
  CMS_LABEL,
  applyImageLocalization,
  buildExcerpt,
  cleanPostsDir,
  ghGraphql,
  parseQuartoPost,
  requireEnv,
  writeQuartoPost,
} from "./lib/common.mjs";

const ORG_REPO = requireEnv("REPO");
const token = requireEnv("GITHUB_TOKEN");

const [owner, repo] = ORG_REPO.split("/");
if (!owner || !repo) throw new Error("Invalid REPO. Expected owner/name.");

const QUERY = `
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

function isPublished(discussion) {
  return (discussion.labels?.nodes ?? []).some((label) => label.name === CMS_LABEL);
}

async function fetchDiscussions() {
  const all = [];
  let cursor = null;
  let hasNextPage = true;

  while (hasNextPage) {
    const data = await ghGraphql(QUERY, { owner, repo, cursor }, token);
    const discussions = data.data.repository.discussions;
    if (!discussions) throw new Error("Discussions is not enabled on this repository.");
    all.push(...(discussions.nodes || []));
    hasNextPage = discussions.pageInfo.hasNextPage;
    cursor = discussions.pageInfo.endCursor;
  }

  return all;
}

async function main() {
  const all = await fetchDiscussions();
  const discussions = all.filter(isPublished);

  cleanPostsDir();

  let generated = 0;
  let failed = 0;

  for (const discussion of discussions) {
    try {
      const parsed = parseQuartoPost(discussion.body);
      const localized = await applyImageLocalization(parsed);
      const description = buildExcerpt(localized.description, localized.markdownContent);
      writeQuartoPost({
        ...localized,
        description,
        discussionId: discussion.number,
      });
      generated++;
      console.log(`Generated: ${parsed.slug}`);
    } catch (e) {
      failed++;
      console.error(`[skip] Discussion #${discussion.number}: ${e.message}`);
    }
  }

  console.log(`Done. ${generated} posts from Discussions (${failed} skipped).`);
  if (failed > 0 && generated === 0 && discussions.length > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
