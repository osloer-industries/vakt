import { describe, test, expect, afterAll } from "bun:test";
import { mkdtempSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareOsSandboxSession } from "../../src/lib/os-sandbox/wrap-stdio";
import { PolicySchema } from "../../src/lib/schemas";
import { AuditStore } from "../../src/lib/audit";
import { resolveOsSandboxBinaries } from "../../src/lib/os-sandbox/deps";
import { loadAgentConfig } from "../../src/lib/config";

const agentConfig = loadAgentConfig();

const isLinux = process.platform === "linux";
const hasBwrap = isLinux && (() => {
  try {
    resolveOsSandboxBinaries(agentConfig);
    return true;
  } catch {
    return false;
  }
})();

describe.if(hasBwrap)("os-sandbox live enforcement (linux + bwrap)", () => {
  const workspace = mkdtempSync(join(tmpdir(), "vakt-live-"));
  const secretPath = join(workspace, "secret.txt");
  writeFileSync(secretPath, "top-secret", "utf-8");
  const dbPath = join(tmpdir(), `vakt-live-audit-${String(Date.now())}.db`);
  const store = new AuditStore(dbPath);
  store.init();

  afterAll(() => {
    rmSync(workspace, { recursive: true, force: true });
    rmSync(dbPath, { force: true });
  });

  test("blocks reading a denied path", async () => {
    const policy = PolicySchema.parse({
      version: "1",
      default: "allow",
      servers: {
        srv: { sandbox: { read: { deny: [secretPath] } } },
      },
    });
    const server = { command: "cat", args: [secretPath], cwd: workspace, global: false };
    const session = await prepareOsSandboxSession({
      serverName: "srv",
      server,
      policy,
      agentConfig,
      store,
      sessionId: "live-1",
    });

    const proc = Bun.spawn(session.argv, {
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, ...session.env, PATH: "/usr/bin:/bin" },
    });
    const stdout = await new Response(proc.stdout).text();
    await proc.exited;
    await session.cleanup();
    expect(stdout).not.toContain("top-secret");
  });

  test("allows writing inside workspace", async () => {
    const policy = PolicySchema.parse({ version: "1", default: "allow" });
    const outfile = join(workspace, "out.txt");
    const server = { command: "touch", args: ["out.txt"], cwd: workspace, global: false };
    const session = await prepareOsSandboxSession({
      serverName: "srv",
      server,
      policy,
      agentConfig,
      store,
      sessionId: "live-2",
    });

    const proc = Bun.spawn(session.argv, {
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, ...session.env, PATH: "/usr/bin:/bin" },
    });
    const code = await proc.exited;
    await session.cleanup();
    expect(code).toBe(0);
    expect(existsSync(outfile)).toBe(true);
  });

  test("records network denial in audit.db", async () => {
    const curl = Bun.which("curl");
    if (!curl) return;

    const policy = PolicySchema.parse({
      version: "1",
      default: "allow",
      servers: { srv: { sandbox: { network: { allow: [] } } } },
    });
    const server = {
      command: "curl",
      args: ["-sS", "--max-time", "2", "http://example.com/"],
      cwd: workspace,
      global: false,
    };
    const session = await prepareOsSandboxSession({
      serverName: "srv",
      server,
      policy,
      agentConfig,
      store,
      sessionId: "live-3",
    });

    const proc = Bun.spawn(session.argv, {
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, ...session.env, PATH: "/usr/bin:/bin" },
    });
    await proc.exited;
    await session.cleanup();

    const rows = store.querySandboxViolations({ serverName: "srv", limit: 20 });
    expect(rows.some((r) => r.kind === "network")).toBe(true);
  });
});