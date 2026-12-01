import { afterEach, describe, expect, test } from "bun:test";

import {
  fetchPost,
  githubApiHeaders,
  LISTING_REVALIDATE_SECONDS,
  orderPosts,
  selectImageUrls,
  settleFetchedPosts,
} from "./fetch";
import { CONTENTS_API_URL, RAW_CONTENT_BASE } from "./source";
import type { Post } from "../types/post";

const post = (slug: string, date: string): Post => ({
  slug,
  title: slug,
  date,
  summary: "s",
  tags: [],
  maturity: "published",
  lang: ["en"],
  elsewhere: [],
  body: "",
});

describe("orderPosts", () => {
  test("puts the newest first", () => {
    const ordered = orderPosts([
      post("old", "2026-03-22"),
      post("new", "2026-07-01"),
      post("mid", "2026-06-14"),
    ]);

    expect(ordered.map((entry) => entry.slug)).toEqual(["new", "mid", "old"]);
  });
});

describe("selectImageUrls", () => {
  test("finds remote images and ignores local ones", () => {
    const urls = selectImageUrls(
      "![a](https://cdn.example.com/a.webp)\n![b](/already/local.png)\n![c](http://x.test/c.jpg)",
    );

    expect(urls).toEqual(["https://cdn.example.com/a.webp", "http://x.test/c.jpg"]);
  });

  test("returns each url once even when a post repeats it", () => {
    const urls = selectImageUrls("![a](https://x.test/a.webp) ![again](https://x.test/a.webp)");

    expect(urls).toEqual(["https://x.test/a.webp"]);
  });

  test("captures the URL when the image has a title, ignoring the title text", () => {
    const urls = selectImageUrls('![alt](https://example.com/x.webp "a title")');

    expect(urls).toEqual(["https://example.com/x.webp"]);
  });

  // Posts are written to render on GitHub, where an image committed alongside
  // the post is `../assets/x.jpg`. Skipping those left every such image
  // unvendored, and so unrendered.
  test("resolves a repo-relative image to its absolute source URL", () => {
    const urls = selectImageUrls("![hero](../assets/hero.jpg)");

    expect(urls).toEqual([`${RAW_CONTENT_BASE}assets/hero.jpg`]);
  });

  // Deduplication has to happen after resolution, not before: two spellings of
  // the same file must become one download and - more importantly - one key,
  // so the renderer's lookup cannot miss depending on how it was written.
  test("collapses two spellings of the same repo-relative file", () => {
    const urls = selectImageUrls("![a](../assets/hero.jpg) ![b](.././assets/hero.jpg)");

    expect(urls).toEqual([`${RAW_CONTENT_BASE}assets/hero.jpg`]);
  });
});

// I3: one malformed post must not take down every post. `fetchRawPosts`
// itself calls the real `fetch` global, so this exercises the isolable piece
// of its logic directly instead.
describe("settleFetchedPosts", () => {
  test("keeps a fulfilled post and drops a rejected one, without throwing", () => {
    const paths = ["posts/good.md", "posts/bad.md"];
    const results: PromiseSettledResult<Post>[] = [
      { status: "fulfilled", value: post("good", "2026-01-01") },
      { status: "rejected", reason: new Error("missing front matter") },
    ];

    const kept = settleFetchedPosts(paths, results);

    expect(kept.map((entry) => entry.slug)).toEqual(["good"]);
  });

  test("keeps every post when all settle fulfilled", () => {
    const paths = ["posts/a.md", "posts/b.md"];
    const results: PromiseSettledResult<Post>[] = [
      { status: "fulfilled", value: post("a", "2026-01-01") },
      { status: "fulfilled", value: post("b", "2026-02-01") },
    ];

    expect(settleFetchedPosts(paths, results).map((entry) => entry.slug)).toEqual(["a", "b"]);
  });

  test("returns an empty array, not a throw, when every post rejects", () => {
    const paths = ["posts/bad.md"];
    const results: PromiseSettledResult<Post>[] = [
      { status: "rejected", reason: new Error("bad front matter") },
    ];

    expect(settleFetchedPosts(paths, results)).toEqual([]);
  });
});

// The listing call is the only one that hits api.github.com, which allows 60
// requests/hour per IP unauthenticated. GitHub Actions runners share IPs, so
// that budget is spent by strangers and the listing 403s at random - it took
// down a required check on an unrelated PR. Authenticating raises it to
// 5000/hour. Header construction is the isolable piece; `listPostPaths` calls
// the real fetch global, same reasoning as `settleFetchedPosts` above.
// Without the cache hint every post page, its metadata and its OG image each
// re-listed the repo: ~30 anonymous calls per build against a 60/hour limit,
// so a second local build in the hour failed (#88).
describe("fetchPost", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const postMarkdown = `---
title: "New post"
date: 2026-12-01
summary: "Published after the listing was cached."
tags: [events]
maturity: published
lang: [en]
---

Body.
`;

  type Init = RequestInit & { next?: { revalidate?: number } };

  // Stubs fetch: the listing returns `listed`, the raw host answers `raw`.
  function stub(listed: string[], raw: Response) {
    const calls: [string, Init][] = [];
    globalThis.fetch = (async (url: string, init: Init = {}) => {
      calls.push([url, init]);
      if (url === CONTENTS_API_URL) {
        return Response.json(listed.map((path) => ({ name: path, type: "file", path })));
      }
      return raw.clone();
    }) as unknown as typeof fetch;
    return calls;
  }

  test("asks Next.js to cache the posts listing for an hour", async () => {
    const calls = stub([], new Response("", { status: 404 }));

    expect(await fetchPost("no-such-post", new Map())).toBeNull();
    const listing = calls.filter(([url]) => url === CONTENTS_API_URL);
    expect(listing).toHaveLength(1);
    expect(listing[0][1].next?.revalidate).toBe(LISTING_REVALIDATE_SECONDS);
    expect(LISTING_REVALIDATE_SECONDS).toBe(3600);
  });

  // The cached listing can predate a just-published post; trusting it alone
  // would 404 a fresh link for up to an hour.
  test("renders a post the cached listing doesn't name yet", async () => {
    const calls = stub([], new Response(postMarkdown));

    expect((await fetchPost("new-post", new Map()))?.title).toBe("New post");
    expect(calls.map(([url]) => url)).toEqual([
      CONTENTS_API_URL,
      `${RAW_CONTENT_BASE}posts/new-post.md`,
    ]);
  });

  test("returns null only when the raw host says 404", async () => {
    stub([], new Response("", { status: 404 }));
    expect(await fetchPost("gone", new Map())).toBeNull();
  });

  // A null during revalidation would replace a good cached page with a 404.
  test("throws on any other raw failure", async () => {
    stub([], new Response("", { status: 500 }));
    await expect(fetchPost("new-post", new Map())).rejects.toThrow("failed: 500");
  });

  // The slug comes from the URL; the listing used to be the only guard
  // against it naming some other file in the repo.
  test("rejects a slug that isn't a plain slug without fetching it", async () => {
    const calls = stub([], new Response(postMarkdown));

    expect(await fetchPost("../README", new Map())).toBeNull();
    expect(await fetchPost("Upper-Case", new Map())).toBeNull();
    expect(calls.every(([url]) => url === CONTENTS_API_URL)).toBe(true);
  });
});

describe("githubApiHeaders", () => {
  test("authenticates when a token is available", () => {
    expect(githubApiHeaders("ghs_example")).toEqual({
      Accept: "application/vnd.github+json",
      Authorization: "Bearer ghs_example",
    });
  });

  test("omits Authorization entirely when there is no token", () => {
    expect(githubApiHeaders(undefined)).toEqual({ Accept: "application/vnd.github+json" });
  });

  // CI and shell environments routinely set an unset variable to "". Sending
  // `Authorization: Bearer ` is worse than sending nothing: GitHub rejects a
  // malformed credential with 401 instead of falling back to the anonymous
  // rate limit, turning a slow path into a hard failure.
  test("treats an empty or whitespace token as absent", () => {
    expect(githubApiHeaders("")).toEqual({ Accept: "application/vnd.github+json" });
    expect(githubApiHeaders("   ")).toEqual({ Accept: "application/vnd.github+json" });
  });

  test("trims a token that arrived with stray whitespace", () => {
    expect(githubApiHeaders("  ghs_example\n")).toEqual({
      Accept: "application/vnd.github+json",
      Authorization: "Bearer ghs_example",
    });
  });
});
