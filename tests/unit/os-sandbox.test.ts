import { afterEach, beforeAll, beforeEach, describe, expect, test, afterAll } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildLinuxBwrapArgv } from "../../src/lib/os-sandbox/linux-bwrap";
import { renderSeatbeltProfile } from "../../src/lib/os-sandbox/macos-seatbelt";
import { hostAllowedByList, hostMatchesDomainPattern } from "../../src/lib/os-sandbox/domain";
import { resolveServerSandboxPolicy } from "../../src/lib/os-sandbox/resolve-policy";
import { PolicySchema } from "../../src/lib/schemas";
import { AuditStore } from "../../src/lib/audit";
import { resolveOsSandboxBinaries } from "../../src/lib/os-sandbox/deps";
import { loadAgentConfig } from "../../src/lib/config";
import { startAllowlistNetworkProxy } from "../../src/lib/os-sandbox/network-proxy";
import {
  buildOutboundTcpConnectPlan,
  setOutboundHostnameResolverForTests,
} from "../../src/lib/os-sandbox/outbound-tcp";
import { connect } from "node:net";

beforeEach(() => {
  setOutboundHostnameResolverForTests(undefined);
});

describe("os-sandbox domain allowlist", () => {
  test("matches wildcard suffix domains", () => {
    expect(hostMatchesDomainPattern("api.github.com", "*.github.com")).toBe(true);
    expect(hostMatchesDomainPattern("evil.com", "*.github.com")).toBe(false);
  });

  test("default-deny when allow list is empty", () => {
    const verdict = hostAllowedByList("example.com", [], []);
    expect(verdict.allowed).toBe(false);
    expect(verdict.matchedRule).toBe("network.default-deny");
  });

  test("honours allow then deny", () => {
    const verdict = hostAllowedByList("blocked.github.com", ["*.github.com"], ["blocked.github.com"]);
    expect(verdict.allowed).toBe(false);
  });
});

describe("os-sandbox policy resolution", () => {
  test("merges server-specific sandbox overrides", () => {
    const workspace = "/tmp/vakt-ws";
    const policy = PolicySchema.parse({
      version: "1",
      default: "deny",
      sandboxDefaults: {
        network: { allow: ["domain:registry.npmjs.org"] },
      },
      servers: {
        "*": { sandbox: { network: { allow: ["domain:github.com"] } } },
        mysrv: { sandbox: { network: { allow: ["domain:example.com"] } } },
      },
    });
    const resolved = resolveServerSandboxPolicy("mysrv", policy, workspace);
    expect(resolved.networkAllow).toContain("domain:registry.npmjs.org");
    expect(resolved.networkAllow).toContain("domain:github.com");
    expect(resolved.networkAllow).toContain("domain:example.com");
    expect(resolved.writeAllow.some((p) => p.includes("vakt-ws"))).toBe(true);
  });

  test("invalid sandbox policy fails closed at parse time", () => {
    expect(() => PolicySchema.parse({ version: "1", default: "deny", sandboxDefaults: { read: { allow: 1 } } }))
      .toThrow();
  });
});

describe("linux bwrap argv generation", () => {
  test("includes bubblewrap mounts and workspace bind", () => {
    const ws = mkdtempSync(join(tmpdir(), "vakt-bwrap-"));
    const policy = resolveServerSandboxPolicy("srv", null, ws);
    const { argv } = buildLinuxBwrapArgv({
      bwrapPath: "/usr/bin/bwrap",
      workspaceAbs: ws,
      policy,
      proxyPort: 9191,
      command: "/usr/bin/node",
      args: ["server.js"],
    });
    expect(argv[0]).toBe("/usr/bin/bwrap");
    expect(argv).toContain("--ro-bind");
    expect(argv).toContain("--bind");
    expect(argv).toContain(ws);
    expect(argv).toContain("--setenv");
    expect(argv).toContain("HTTP_PROXY");
    expect(argv).toContain("http://127.0.0.1:9191");
    expect(argv.at(-2)).toBe("/usr/bin/node");
    expect(argv.at(-1)).toBe("server.js");
    rmSync(ws, { recursive: true, force: true });
  });
});

describe("macOS seatbelt profile generation", () => {
  test("denies outbound network when allowlist empty", () => {
    const ws = mkdtempSync(join(tmpdir(), "vakt-sb-"));
    const policy = resolveServerSandboxPolicy("srv", null, ws);
    const profile = renderSeatbeltProfile({ workspaceAbs: ws, policy, proxyPort: 8080 });
    expect(profile).toContain("(deny default)");
    expect(profile).toContain("(deny network-outbound)");
    expect(profile).toContain("localhost:8080");
    rmSync(ws, { recursive: true, force: true });
  });
});

describe("approved outbound TCP plan", () => {
  afterEach(() => {
    setOutboundHostnameResolverForTests(undefined);
  });

  test("rejects private IP literals even when allowlisted", () => {
    return expect(
      buildOutboundTcpConnectPlan("10.0.0.1", 443, ["10.0.0.1"], []),
    ).rejects.toThrow();
  });

  test("builds ipv4 connect plan for allowed hostname", async () => {
    setOutboundHostnameResolverForTests(() => Promise.resolve("140.82.112.4"));
    const plan = await buildOutboundTcpConnectPlan("API.GitHub.com", 443, ["*.github.com"], []);
    expect(plan.kind).toBe("ipv4");
    if (plan.kind === "ipv4") {
      expect(plan.port).toBe(443);
      expect(isPrivateIpv4Plan(plan)).toBe(false);
      expect(plan.a).toBe(140);
    }
  });
});

function isPrivateIpv4Plan(plan: { a: number; b: number }): boolean {
  return plan.a === 10 || plan.a === 127 || (plan.a === 192 && plan.b === 168);
}

describe("network allowlist proxy", () => {
  test("denies CONNECT to hosts outside allowlist", async () => {
    const violations: string[] = [];
    const proxy = await startAllowlistNetworkProxy({
      allow: ["example.com"],
      deny: [],
      onDeny: (d) => { violations.push(d.host); },
    });

    await new Promise<void>((resolvePromise, reject) => {
      const socket = connect(proxy.port, "127.0.0.1", () => {
        socket.write("CONNECT blocked.test:443 HTTP/1.1\r\nHost: blocked.test:443\r\n\r\n");
      });
      let data = "";
      socket.on("data", (chunk) => { data += chunk.toString("utf-8"); });
      socket.on("end", () => {
        expect(data).toContain("403");
        expect(violations).toContain("blocked.test");
        resolvePromise();
      });
      socket.on("error", reject);
      setTimeout(() => { socket.destroy(); reject(new Error("timeout")); }, 5_000);
    });

    await proxy.close();
  });
});

describe("audit sandbox violations", () => {
  const dbPath = join(tmpdir(), `vakt-audit-sb-${String(Date.now())}.db`);
  const store = new AuditStore(dbPath);

  beforeAll(() => { store.init(); });
  afterAll(() => { rmSync(dbPath, { force: true }); });

  test("records sandbox violation rows", () => {
    store.recordSandboxViolation({
      sessionId: "sess-1",
      serverName: "github",
      kind: "network",
      detail: "CONNECT evil.test:443",
      policyRule: "network.default-deny",
    });
    const rows = store.querySandboxViolations({ serverName: "github", limit: 10 });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]?.kind).toBe("network");
  });
});

describe("os-sandbox dependencies", () => {
  test.skipIf(process.platform !== "linux")("resolveOsSandboxBinaries finds bwrap on linux", () => {
    const bins = resolveOsSandboxBinaries(loadAgentConfig());
    expect(bins.backend).toBe("linux-bwrap");
    expect(bins.bwrap).toContain("bwrap");
  });
});