import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { findAgentsMdSuppressors } from "../../src/lib/instruction-checks";

describe("findAgentsMdSuppressors", () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync("/tmp/vakt-instruction-checks-");
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it("returns empty when project has no AGENTS.md", () => {
    writeFileSync(join(tmp, "CLAUDE.md"), "# local");
    expect(findAgentsMdSuppressors(tmp)).toEqual([]);
  });

  it("warns when CLAUDE.md sits beside AGENTS.md", () => {
    writeFileSync(join(tmp, "AGENTS.md"), "# team");
    writeFileSync(join(tmp, "CLAUDE.md"), "# override");
    const findings = findAgentsMdSuppressors(tmp);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.kind).toBe("suppressor");
  });

  it("warns when CLAUDE.local.md is in .claude/", () => {
    writeFileSync(join(tmp, "AGENTS.md"), "# team");
    mkdirSync(join(tmp, ".claude"), { recursive: true });
    writeFileSync(join(tmp, ".claude", "CLAUDE.local.md"), "# personal");
    const findings = findAgentsMdSuppressors(tmp);
    expect(findings.some((f) => f.path?.includes("CLAUDE.local.md"))).toBe(true);
  });
});