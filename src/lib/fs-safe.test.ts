import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { readUtf8FileOrSkip, readdirOrEmpty } from "./fs-safe";
import { createTestTempDir, removeTestTempDir } from "./test-temp";

let tmp: string;

describe("fs-safe", () => {
  beforeEach(() => {
    tmp = createTestTempDir("vakt-fs-safe-");
  });
  afterEach(() => removeTestTempDir(tmp));

  test("readUtf8FileOrSkip returns undefined for missing path", () => {
    expect(readUtf8FileOrSkip(join(tmp, "missing.txt"))).toBeUndefined();
  });

  test("readUtf8FileOrSkip reads existing file", () => {
    writeFileSync(join(tmp, "a.txt"), "hello", "utf8");
    expect(readUtf8FileOrSkip(join(tmp, "a.txt"))).toBe("hello");
  });

  test("readdirOrEmpty returns empty list for missing directory", () => {
    expect(readdirOrEmpty(join(tmp, "nope"))).toEqual([]);
  });

  test("readdirOrEmpty lists directory entries", () => {
    mkdirSync(join(tmp, "dir"));
    writeFileSync(join(tmp, "dir", "f.txt"), "x");
    const names = readdirOrEmpty(join(tmp, "dir")).map((e) => e.name);
    expect(names).toContain("f.txt");
  });

  test("readUtf8FileOrSkip skips directories", () => {
    const dir = join(tmp, "subdir");
    mkdirSync(dir);
    expect(readUtf8FileOrSkip(dir)).toBeUndefined();
  });
});