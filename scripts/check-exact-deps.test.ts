import { describe, expect, test } from "bun:test";
import { isRangeSpecifier } from "./check-exact-deps.ts";

describe("isRangeSpecifier", () => {
  test("accepts exact semver pins", () => {
    expect(isRangeSpecifier("1.2.3")).toBe(false);
    expect(isRangeSpecifier("0.303.0")).toBe(false);
  });

  test("rejects caret and tilde ranges", () => {
    expect(isRangeSpecifier("^1.0.0")).toBe(true);
    expect(isRangeSpecifier("~2.3.4")).toBe(true);
  });

  test("allows git and npm aliases", () => {
    expect(isRangeSpecifier("github:osloer-industries/markdown-link-check#v4.0.0-osloer.1")).toBe(
      false,
    );
    expect(isRangeSpecifier("npm:@hughescr/stryker-bun-runner@1.6.0")).toBe(false);
  });
});