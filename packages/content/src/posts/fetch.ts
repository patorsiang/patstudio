import { parsePost } from "./parse";
import { renderPostBody } from "./render";
import { CONTENTS_API_URL, rawUrl, resolvePostAssetUrl } from "./source";
import type { Post, RawPost } from "../types/post";

/**
 * Exported for testing: ordering is a pure decision, worth asserting directly.
 * Generic so it works for both `fetchPosts`'s `Post[]` and `fetchRawPosts`'s
 * `RawPost[]` without losing the raw/sanitised distinction on the way out.
 */
export function orderPosts<T extends Pick<Post, "date">>(posts: readonly T[]): T[] {
  return [...posts].sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Exported for testing. Every image a post points at somewhere other than this
 * site, as an absolute URL - the set `scripts/post-image-manifest.ts` measures.
 *
 * Resolution happens before deduplication so that two spellings of the same
 * file collapse to one key. `render.ts` looks images up by the same resolved
 * URL; if the two ever disagree, a size is recorded under a key nothing asks
 * for and the image silently renders without its dimensions.
 */
export function selectImageUrls(markdown: string): string[] {
  const found = [...markdown.matchAll(/!\[[^\]]*\]\(([^)]*)\)/g)]
    .map((match) => resolvePostAssetUrl(match[1].trim().split(/\s+/)[0]))
    .filter((url): url is string => url !== null);

  return [...new Set(found)];
}

/**
 * Exported for testing: header construction is the isolable piece, the same
 * way `settleFetchedPosts` is for the per-post failure path.
 *
 * `listPostPaths` is the only call that touches api.github.com, and
 * unauthenticated that endpoint allows 60 requests/hour **per IP**. GitHub
 * Actions runners share IPs with every other job on the fleet, so the budget is
 * spent by strangers and the listing 403s on nobody's schedule but theirs - it
 * failed a required check on an unrelated PR, and a plain re-run of identical
 * code passed. Authenticating raises the limit to 5000/hour.
 *
 * The token stays optional on purpose. Local dev and Vercel builds have no
 * `GITHUB_TOKEN`, and `thinking-in-public` is a public repo, so anonymous
 * access still works there - it is only the shared-IP case that needs help.
 * An absent token must therefore degrade to today's behaviour, never fail.
 */
export function githubApiHeaders(token: string | undefined): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json" };

  // Empty and whitespace-only are treated as absent. CI routinely sets an unset
  // variable to "", and `Authorization: Bearer ` is worse than no header at
  // all: GitHub rejects a malformed credential with 401 rather than falling
  // back to the anonymous limit, converting a slow path into a hard failure.
  const trimmed = token?.trim();

  if (trimmed) {
    headers.Authorization = `Bearer ${trimmed}`;
  }

  return headers;
}

/**
 * How long Next.js keeps a good listing, matching the post routes' own
 * `revalidate`. Every post page, its metadata and its OG image call
 * `listPostPaths`, so uncached a single build spent ~30 of the 60 anonymous
 * calls an hour and a second build ran out mid-way (#88). Next's data cache
 * shares the response across build workers and later builds, and stores only
 * 200s, so a 403 is never cached. Outside Next (bun scripts, tests) the
 * `next` option is ignored.
 */
export const LISTING_REVALIDATE_SECONDS = 3600;

async function listPostPaths(): Promise<string[]> {
  // A variable, not an inline literal: `next` is Next's extension to
  // RequestInit, which this package's DOM/bun types don't declare.
  const init: RequestInit & { next: { revalidate: number } } = {
    // GH_TOKEN is the gh CLI's variable; accepted so a local run that already
    // has one authenticates without extra setup.
    headers: githubApiHeaders(process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN),
    next: { revalidate: LISTING_REVALIDATE_SECONDS },
  };
  const response = await fetch(CONTENTS_API_URL, init);

  if (!response.ok) {
    throw new Error(`listing posts failed: ${response.status}`);
  }

  const entries = (await response.json()) as { name: string; type: string; path: string }[];

  return entries
    .filter((entry) => entry.type === "file" && entry.name.endsWith(".md"))
    .map((entry) => entry.path);
}

async function fetchRawPost(path: string): Promise<Post> {
  const response = await fetch(rawUrl(path));

  if (!response.ok) {
    throw new Error(`fetching ${path} failed: ${response.status}`);
  }

  const slug = path.replace(/^posts\//, "").replace(/\.md$/, "");
  return parsePost(slug, await response.text());
}

/**
 * Every post, newest first, with `body` still raw markdown - not rendered to
 * HTML.
 *
 * Exported separately from `fetchPosts` because the manifest script needs
 * markdown link syntax (`![alt](url)`) to find image URLs with
 * `selectImageUrls`, and `renderPostBody` has already turned that into `<img>`
 * tags by the time `fetchPosts` returns. Both the manifest and the index
 * use this same batch loader.
 *
 * Throws only if the listing itself fails, or if every path it names fails
 * to fetch or parse. A single post that fails (missing/malformed front
 * matter, a schema violation) is skipped and logged rather than failing the
 * whole batch - `thinking-in-public` is a personal archive committed to
 * independently of this codebase, and one malformed post should not take
 * down every other post in the listing. But if literally every post failed,
 * that is functionally a total outage from the caller's point of view - an
 * index with zero posts is exactly the "empty page" `lib/posts.ts`'s
 * fallback exists to prevent, even though the failure mode here is parse
 * errors rather than the listing call itself being unreachable.
 *
 * Returns `RawPost[]`, not `Post[]`: the brand stops a future caller from
 * silently feeding raw markdown to something that expects sanitised HTML
 * (or vice versa - `fetchPosts`'s output into `selectImageUrls`, which needs
 * markdown link syntax). The cast below is the one place that brand is
 * applied; it exists only for the compiler; see `RawPost`'s docstring.
 */
export async function fetchRawPosts(): Promise<RawPost[]> {
  const paths = await listPostPaths();
  const results = await Promise.allSettled(paths.map(fetchRawPost));
  const posts = settleFetchedPosts(paths, results);

  if (paths.length > 0 && posts.length === 0) {
    throw new Error(`every post (${paths.length}) failed to fetch or parse`);
  }

  return orderPosts(posts as RawPost[]);
}

/**
 * Exported for testing: the isolable piece of I3's per-post failure
 * handling. Keeps posts whose fetch+parse settled fulfilled, skips (and
 * logs) the ones that rejected.
 */
export function settleFetchedPosts(
  paths: readonly string[],
  results: readonly PromiseSettledResult<Post>[],
): Post[] {
  const posts: Post[] = [];

  for (const [index, result] of results.entries()) {
    if (result.status === "fulfilled") {
      posts.push(result.value);
    } else {
      console.error(`skipping ${paths[index]}:`, result.reason);
    }
  }

  return posts;
}

function renderFetchedPost(
  post: Post,
  imageSizes: ReadonlyMap<string, readonly [number, number]>,
): Post {
  return { ...post, body: renderPostBody(post.body, { imageSizes }) };
}

/**
 * Every post, newest first, with `body` already sanitised HTML.
 *
 * Throws if the listing fails. The app-side accessor catches that and falls
 * back to the committed summaries — the decision to degrade belongs there,
 * not here, so this stays honest about what it could not do.
 *
 * `imageSizes` is supplied by the caller because it is generated at rest by
 * `scripts/post-image-manifest.ts` and lives in the app, not here. The default
 * empty map is the honest degradation: images still render and are still
 * optimized, they just have no reserved height and reflow on load.
 */
export async function fetchPosts(
  imageSizes: ReadonlyMap<string, readonly [number, number]> = new Map(),
): Promise<Post[]> {
  const posts = await fetchRawPosts();
  return posts.map((post) => renderFetchedPost(post, imageSizes));
}

/** Every slug in the live listing and POST_FALLBACK matches this. */
const POST_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * A listed post must load successfully or throw. An unlisted slug is missing
 * only if the raw host also 404s for it.
 */
export async function fetchPost(
  slug: string,
  imageSizes: ReadonlyMap<string, readonly [number, number]>,
): Promise<Post | null> {
  const path = `posts/${slug}.md`;
  if ((await listPostPaths()).includes(path)) {
    return renderFetchedPost(await fetchRawPost(path), imageSizes);
  }

  // Not in the cached listing: possibly published since it was cached. The
  // listing can't be re-fetched uncached here (Next throws
  // DYNAMIC_SERVER_USAGE inside an ISR render), so ask the raw host, which
  // isn't rate-limited. The slug comes from the URL, so it is allowlisted
  // before it becomes a repo path. Only a 404 means "no such post"; any other
  // failure throws so a revalidation keeps the last good page (see getPost).
  if (!POST_SLUG.test(slug)) return null;
  const response = await fetch(rawUrl(path));
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`fetching ${path} failed: ${response.status}`);
  return renderFetchedPost(parsePost(slug, await response.text()), imageSizes);
}
