"use client";

import type { PostSummary } from "@patorsiang/content";
import { useEffect, useMemo, useState } from "react";

import { PostCard } from "@/components/molecules/PostCard";
import { controlClassName } from "@/lib/control-class-name";

/** A tag needs this many posts to earn a filter button; one-post tags add noise. */
const MIN_POSTS_PER_TAG = 2;

/** Exported for testing. Tags shared by enough posts, most used first. */
export function filterTags(posts: readonly Pick<PostSummary, "tags">[]): string[] {
  const counts = new Map<string, number>();
  for (const tag of posts.flatMap((post) => post.tags)) {
    counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }

  return [...counts]
    .filter(([, count]) => count >= MIN_POSTS_PER_TAG)
    .sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b))
    .map(([tag]) => tag);
}

/**
 * The post list with a tag filter (#96). Filtering runs here rather than on
 * the server: reading `?tag=` there would turn the ISR page dynamic. The
 * choice is mirrored into `?tag=` so a filtered list can be shared. Without
 * JavaScript the filter row is hidden and every post shows.
 */
export function PostList({ posts }: { readonly posts: readonly PostSummary[] }) {
  const tags = useMemo(() => filterTags(posts), [posts]);
  const [tag, setTag] = useState<string | null>(null);

  // Read after mount, not during render: the prerendered HTML has no query,
  // so reading it on the first render would mismatch at hydration.
  useEffect(() => {
    const fromUrl = new URLSearchParams(globalThis.location.search).get("tag");
    const timeoutId = globalThis.setTimeout(() => {
      setTag(fromUrl && tags.includes(fromUrl) ? fromUrl : null);
    }, 0);
    return () => globalThis.clearTimeout(timeoutId);
  }, [tags]);

  function choose(next: string | null) {
    setTag(next);
    const url = new URL(globalThis.location.href);
    if (next) {
      url.searchParams.set("tag", next);
    } else {
      url.searchParams.delete("tag");
    }
    globalThis.history.replaceState(globalThis.history.state, "", url);
  }

  const shown = tag ? posts.filter((post) => post.tags.includes(tag)) : posts;

  return (
    <>
      {tags.length > 0 ? (
        // A native fieldset, not role="group" (Sonar S6819); the reset undoes
        // its default border, padding and min-inline-size.
        <fieldset className="m-0 mt-8 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0 noscript:hidden">
          <legend className="sr-only">Filter posts by tag</legend>
          {[null, ...tags].map((option) => (
            <button
              key={option ?? "all"}
              type="button"
              aria-pressed={tag === option}
              className={controlClassName(tag === option)}
              onClick={() => choose(option)}
            >
              {option ?? "All"}
            </button>
          ))}
        </fieldset>
      ) : null}

      {/* Announced on change, so a screen-reader user hears the filter worked. */}
      <p aria-live="polite" className="mt-4 text-sm text-(--color-text-muted) noscript:hidden">
        {tag ? `${shown.length} of ${posts.length} posts tagged ${tag}` : `${posts.length} posts`}
      </p>

      <div className="mt-4 grid gap-5 lg:grid-cols-2">
        {shown.map((post) => (
          <PostCard key={post.slug} post={post} />
        ))}
      </div>
    </>
  );
}
