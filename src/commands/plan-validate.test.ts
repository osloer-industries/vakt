import { describe, it, expect } from "bun:test";
import { spawnSync } from "bun";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

const VAKT = join(dirname(fileURLToPath(import.meta.url)), "../vakt.sh");

function runInAgents(
  agentsDir: string,
  args: string[],
  input?: string,
): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync([VAKT, ...args], {
    env: {
      ...process.env,
      AGENTS_DIR: agentsDir,
      HOME: dirname(agentsDir),
      AGENTS_SECRETS_BACKEND: "env",
      VAKT_TEST_MODE: "1",
    },
    stdin: input === undefined ? undefined : new Blob([input]),
  });
  return {
    status: result.exitCode,
    stdout: new TextDecoder().decode(result.stdout),
    stderr: new TextDecoder().decode(result.stderr),
  };
}

describe("plan-validate command", () => {
  it("plan-validate --help is available", () => {
    const tmp = mkdtempSync(join(tmpdir(), "vakt-plan-cmd-"));
    const agentsDir = join(tmp, ".agents");
    mkdirSync(agentsDir, { recursive: true });
    try {
      const r = runInAgents(agentsDir, ["plan-validate", "--help"]);
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("--ci");
      expect(r.stdout).toContain("--server");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("exits 1 when AGENTS_DIR is missing", () => {
    const tmp = mkdtempSync(join(tmpdir(), "vakt-plan-cmd-"));
    const agentsDir = join(tmp, ".agents");
    const r = runInAgents(agentsDir, ["plan-validate"]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("Run 'vakt init' first");
    rmSync(tmp, { recursive: true, force: true });
  });

  it("validates a plan file with no tool mentions", () => {
    const tmp = mkdtempSync(join(tmpdir(), "vakt-plan-cmd-"));
    const agentsDir = join(tmp, ".agents");
    mkdirSync(agentsDir, { recursive: true });
    const planPath = join(tmp, "plan.md");
    writeFileSync(planPath, "Only narrative text here.\n", "utf-8");
    try {
      const r = runInAgents(agentsDir, ["plan-validate", planPath]);
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("No tool mentions");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("exits 1 with --ci when policy denies a tool", () => {
    const tmp = mkdtempSync(join(tmpdir(), "vakt-plan-cmd-"));
    const agentsDir = join(tmp, ".agents");
    mkdirSync(agentsDir, { recursive: true });
    writeFileSync(
      join(agentsDir, "policy.json"),
      JSON.stringify({
        version: "1",
        default: "deny",
        registryPolicy: "warn-unverified",
        tools: { allow: ["Read"], deny: ["WebSearch"] },
      }),
      "utf-8",
    );
    const planPath = join(tmp, "plan.md");
    writeFileSync(planPath, "Step 1: WebSearch(\"query\")\n", "utf-8");
    try {
      const r = runInAgents(agentsDir, ["plan-validate", "--ci", planPath]);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain("error");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("reads plan text from stdin", () => {
    const tmp = mkdtempSync(join(tmpdir(), "vakt-plan-cmd-"));
    const agentsDir = join(tmp, ".agents");
    mkdirSync(agentsDir, { recursive: true });
    try {
      const r = runInAgents(agentsDir, ["plan-validate"], "Step 1: Read(\"x\")\n");
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("Found 1 tool mention");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});