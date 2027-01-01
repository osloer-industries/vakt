import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { spawnSync } from "bun";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { AuditStore } from "../lib/audit";

const VAKT = join(dirname(fileURLToPath(import.meta.url)), "../vakt.sh");

function runAudit(
  agentsDir: string,
  args: string[],
): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync([VAKT, "audit", ...args], {
    env: {
      ...process.env,
      AGENTS_DIR: agentsDir,
      HOME: dirname(agentsDir),
      AGENTS_SECRETS_BACKEND: "env",
      VAKT_TEST_MODE: "1",
    },
  });
  return {
    status: result.exitCode,
    stdout: new TextDecoder().decode(result.stdout),
    stderr: new TextDecoder().decode(result.stderr),
  };
}

describe("audit export", () => {
  let tmp = "";
  let agentsDir = "";

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "vakt-audit-cmd-"));
    agentsDir = join(tmp, ".agents");
    mkdirSync(agentsDir, { recursive: true });
    const store = new AuditStore(join(agentsDir, "audit.db"));
    store.init();
    const now = Date.now();
    store.recordToolCall({
      sessionId: "s-test",
      serverName: "demo",
      toolName: "Read",
      runtime: "local",
      provider: "cursor",
      policyResult: "allow",
      startedAt: now,
      endedAt: now + 1,
      responseOk: true,
    });
  });

  afterEach(() => {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  it("exports JSON by default", () => {
    const r = runAudit(agentsDir, ["export", "--limit", "5"]);
    expect(r.status).toBe(0);
    expect(r.stdout.trim().startsWith("[")).toBe(true);
  });

  it("accepts --compress-rtk and returns output", () => {
    const r = runAudit(agentsDir, ["export", "--limit", "5", "--compress-rtk"]);
    expect(r.status).toBe(0);
    expect(r.stdout.length).toBeGreaterThan(0);
  });

  it("audit export --help lists --compress-rtk", () => {
    const r = runAudit(agentsDir, ["export", "--help"]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("--compress-rtk");
  });
});