import { describe, expect, test } from "bun:test";

import {
  findForbiddenTrackedInstructionFiles,
  resolveClaudeInstructionViolations,
} from "./check-no-claude-md.ts";

describe("findForbiddenTrackedInstructionFiles", () => {
  test("flags tracked CLAUDE.md paths", () => {
    const violations = findForbiddenTrackedInstructionFiles([
      "src/index.ts",
      "CLAUDE.md",
      "AGENTS.md",
    ]);
    expect(violations).toEqual(["CLAUDE.md"]);
  });

  test("returns empty when no forbidden paths are tracked", () => {
    expect(findForbiddenTrackedInstructionFiles(["AGENTS.md", "src/index.ts"])).toEqual([]);
  });
});

describe("resolveClaudeInstructionViolations", () => {
  test("passes on the vakt repo root", () => {
    expect(resolveClaudeInstructionViolations(process.cwd())).toEqual([]);
  });
});