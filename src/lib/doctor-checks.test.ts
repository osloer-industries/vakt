import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { oldClaudeWarning, suppressorWarning } from "./doctor-checks";

describe("suppressorWarning", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
    dirs.length = 0;
  });

  test("returns null when AGENTS.md is missing", () => {
    const root = join(tmpdir(), `vakt-doc-${Date.now()}`);
    mkdirSync(root);
    dirs.push(root);
    expect(suppressorWarning(root)).toBeNull();
  });

  test("flags CLAUDE.md in project root", () => {
    const root = join(tmpdir(), `vakt-doc-${Date.now()}`);
    mkdirSync(root);
    dirs.push(root);
    writeFileSync(join(root, "AGENTS.md"), "# agents");
    writeFileSync(join(root, "CLAUDE.md"), "# claude");
    expect(suppressorWarning(root)).toContain("CLAUDE.md");
  });
});

describe("oldClaudeWarning", () => {
  test("returns null when claude is not on PATH", () => {
    const pathKey = process.platform === "win32" ? "Path" : "PATH";
    const saved = process.env[pathKey];
    process.env[pathKey] = "";
    try {
      expect(oldClaudeWarning()).toBeNull();
    } finally {
      if (saved === undefined) delete process.env[pathKey];
      else process.env[pathKey] = saved;
    }
  });
});