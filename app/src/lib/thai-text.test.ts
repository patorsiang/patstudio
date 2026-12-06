import { describe, expect, test } from "bun:test";

import { isThaiOnly } from "./thai-text";

describe("isThaiOnly", () => {
  test("is true only when the body can't be read in English", () => {
    expect(isThaiOnly({ lang: ["th"] })).toBe(true);
    expect(isThaiOnly({ lang: ["en", "th"] })).toBe(false);
    expect(isThaiOnly({ lang: ["en"] })).toBe(false);
  });
});
