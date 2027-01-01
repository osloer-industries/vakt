import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import {
  checkFrozenBunInstallLines,
  checkPackageJsonDepVersions,
  collectPackageJsonPaths,
  isRangeSpecifier,
  runExactDepsCheck,
} from "./check-exact-deps.ts";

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

describe("checkPackageJsonDepVersions", () => {
  test("reports caret ranges in dependencies", () => {
    const content = JSON.stringify({
      dependencies: { lodash: "^4.0.0" },
    });
    const issues = checkPackageJsonDepVersions("pkg/package.json", content);
    expect(issues.length).toBe(1);
    expect(issues[0]).toContain("lodash");
    expect(issues[0]).toContain("^4.0.0");
  });

  test("accepts exact pins", () => {
    const content = JSON.stringify({
      devDependencies: { zod: "4.6.7" },
    });
    expect(checkPackageJsonDepVersions("pkg/package.json", content)).toEqual([]);
  });
});

describe("checkFrozenBunInstallLines", () => {
  test("flags unfrozen bun install", () => {
    const content = 'run: bun install --ignore-scripts\n';
    const issues = checkFrozenBunInstallLines("ci.yml", content);
    expect(issues.length).toBe(1);
    expect(issues[0]).toContain("--frozen-lockfile");
  });

  test("allows frozen bun install", () => {
    const content = "run: bun install --frozen-lockfile --ignore-scripts\n";
    expect(checkFrozenBunInstallLines("ci.yml", content)).toEqual([]);
  });
});

describe("collectPackageJsonPaths", () => {
  test("finds nested package.json under tests without separate stat before read", () => {
    const root = mkdtempSync(join(tmpdir(), "exact-deps-"));
    try {
      mkdirSync(join(root, "tests", "fixtures", "mcp"), { recursive: true });
      writeFileSync(join(root, "package.json"), "{}");
      writeFileSync(join(root, "tests", "fixtures", "mcp", "package.json"), "{}");
      const paths = collectPackageJsonPaths(root);
      expect(paths.some((p) => p.endsWith("tests/fixtures/mcp/package.json"))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("runExactDepsCheck", () => {
  test("surfaces range and unfrozen install issues from in-memory fixture tree", () => {
    const root = mkdtempSync(join(tmpdir(), "exact-deps-run-"));
    try {
      writeFileSync(
        join(root, "package.json"),
        JSON.stringify({
          dependencies: { bad: "^1.0.0" },
          scripts: { install: "bun install" },
        }),
      );
      mkdirSync(join(root, ".github", "workflows"), { recursive: true });
      writeFileSync(
        join(root, ".github", "workflows", "ci.yml"),
        "jobs:\n  x:\n    steps:\n      - run: bun install\n",
      );
      const issues = runExactDepsCheck(root);
      expect(issues.some((m) => m.includes("bad") && m.includes("^1.0.0"))).toBe(true);
      expect(issues.filter((m) => m.includes("frozen-lockfile")).length).toBeGreaterThanOrEqual(2);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});