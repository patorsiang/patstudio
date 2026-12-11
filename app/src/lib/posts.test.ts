import { afterEach, beforeEach, describe, expect, spyOn, test, type Mock } from "bun:test";
import { POST_FALLBACK } from "@patorsiang/content/posts";

import { getPost, getPosts } from "./posts";

let fetchMock: Mock<(...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>>;

beforeEach(() => {
  fetchMock = spyOn(globalThis, "fetch").mockRejectedValue(new Error("network down"));
});

afterEach(() => fetchMock.mockRestore());

describe("getPosts", () => {
  test("falls back to POST_FALLBACK when the live fetch fails", async () => {
    const posts = await getPosts();

    expect(posts).toEqual([...POST_FALLBACK]);
  });

  // /posts hands this list to a client component, so any field left on it is
  // serialized into the page. A rendered body there tripled the HTML (#123).
  test("returns summaries without the post body", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === "api.github.com") {
        return Response.json([{ name: "a.md", type: "file", path: "posts/a.md" }]);
      }
      return new Response(`---
title: A post
date: 2026-06-14
summary: A summary
maturity: published
lang: [en]
---
A long body.`);
    });

    const [post] = await getPosts();

    expect(post).toMatchObject({ slug: "a", title: "A post" });
    expect(post).not.toHaveProperty("body");
  });
});

describe("getPost", () => {
  test("throws when the listing fails", async () => {
    await expect(getPost(POST_FALLBACK[0].slug)).rejects.toThrow("network down");
  });

  // An unlisted slug may be a post published since the listing was cached, so
  // it is missing only once the raw host 404s too (#88); a raw outage throws.
  test("reports a post as missing only when it is unlisted and the raw host 404s", async () => {
    const goodSlug = POST_FALLBACK[0].slug;
    const goodPost = `---
title: A working post
date: 2026-06-14
summary: A summary
maturity: published
lang: [en]
---
An **available** post.`;
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === "api.github.com") {
        return Response.json(
          [goodSlug, "unavailable"].map((slug) => ({
            name: `${slug}.md`,
            type: "file",
            path: `posts/${slug}.md`,
          })),
        );
      }
      if (url.pathname.endsWith(`/posts/${goodSlug}.md`)) return new Response(goodPost);
      if (url.pathname.endsWith("/posts/missing.md")) return new Response(null, { status: 404 });
      return new Response(null, { status: 503 });
    });

    await expect(getPosts()).resolves.toMatchObject([{ slug: goodSlug }]);
    await expect(getPost(goodSlug)).resolves.toMatchObject({
      body: "<p>An <strong>available</strong> post.</p>\n",
    });
    await expect(getPost("missing")).resolves.toBeNull();
    await expect(getPost("unavailable")).rejects.toThrow(
      "fetching posts/unavailable.md failed: 503",
    );
    await expect(getPost("unlisted-during-outage")).rejects.toThrow(
      "fetching posts/unlisted-during-outage.md failed: 503",
    );
  });
});
