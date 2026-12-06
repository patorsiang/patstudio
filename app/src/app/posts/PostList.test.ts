import { describe, expect, test } from "bun:test";

import { filterTags } from "./PostList";

describe("filterTags", () => {
  test("keeps tags on two or more posts, most used first, ties alphabetical", () => {
    const posts = [
      { tags: ["events", "ai"] },
      { tags: ["events", "react"] },
      { tags: ["events", "ai", "css"] },
      { tags: ["career", "css"] },
    ];

    expect(filterTags(posts)).toEqual(["events", "ai", "css"]);
  });

  test("returns nothing when no tag is shared", () => {
    expect(filterTags([{ tags: ["a"] }, { tags: ["b"] }])).toEqual([]);
  });
});
