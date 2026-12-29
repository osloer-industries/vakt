import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { connect, createServer, type Server } from "node:net";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { AuditStore } from "../audit";
import { startAllowlistNetworkProxy } from "./network-proxy";
import { setOutboundHostnameResolverForTests } from "./outbound-tcp";

async function assertIpv6LoopbackAvailableAsync(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", (err) => {
      reject(new Error(`::1 is not available for SSRF proxy tests: ${err.message}`));
    });
    probe.listen(0, "::1", () => {
      probe.close((err) => (err ? reject(err) : resolve()));
    });
  });
}

type Canary = {
  server: Server;
  ipv4Hits: number;
  ipv6Hits: number;
  ipv4Port: number;
  ipv6Port: number;
  close(): Promise<void>;
};

async function startCanaryListeners(): Promise<Canary> {
  const state = { ipv4Hits: 0, ipv6Hits: 0 };
  const ipv4 = createServer((socket) => {
    state.ipv4Hits += 1;
    socket.end();
  });
  const ipv6 = createServer((socket) => {
    state.ipv6Hits += 1;
    socket.end();
  });

  await new Promise<void>((resolve, reject) => {
    ipv4.once("error", reject);
    ipv4.listen(0, "127.0.0.1", () => { resolve(); });
  });
  await new Promise<void>((resolve, reject) => {
    ipv6.once("error", reject);
    ipv6.listen(0, "::1", () => { resolve(); });
  });

  const ipv4Addr = ipv4.address();
  const ipv6Addr = ipv6.address();
  if (!ipv4Addr || typeof ipv4Addr === "string") {
    throw new Error("vakt: canary ipv4 address missing");
  }
  if (!ipv6Addr || typeof ipv6Addr === "string") {
    throw new Error("vakt: canary ipv6 address missing");
  }

  return {
    server: ipv4,
    get ipv4Hits() { return state.ipv4Hits; },
    get ipv6Hits() { return state.ipv6Hits; },
    ipv4Port: ipv4Addr.port,
    ipv6Port: ipv6Addr.port,
    close: () => new Promise((resolve, reject) => {
      ipv6.close((err6) => {
        if (err6) { reject(err6); return; }
        ipv4.close((err4) => (err4 ? reject(err4) : resolve()));
      });
    }),
  };
}

async function proxyConnectExpectDenied(opts: {
  proxyPort: number;
  connectLine: string;
  timeoutMs?: number;
}): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? 5_000;
  return await new Promise((resolve, reject) => {
    const socket = connect(opts.proxyPort, "127.0.0.1", () => {
      socket.write(`${opts.connectLine}\r\n\r\n`);
    });
    let data = "";
    socket.on("data", (chunk) => { data += chunk.toString("utf-8"); });
    socket.on("end", () => { resolve(data); });
    socket.on("error", reject);
    setTimeout(() => {
      socket.destroy();
      reject(new Error(`proxy CONNECT timed out after ${String(timeoutMs)}ms`));
    }, timeoutMs);
  });
}

describe("allowlist network proxy SSRF regression", () => {
  beforeAll(async () => {
    await assertIpv6LoopbackAvailableAsync();
  });

  afterEach(() => {
    setOutboundHostnameResolverForTests(undefined);
  });

  test("preflight: ::1 must be bindable", () => {
    return expect(assertIpv6LoopbackAvailableAsync()).resolves.toBeUndefined();
  });

  test("denies CONNECT to bracketed ::1, audits, and never hits canary", async () => {
    const canary = await startCanaryListeners();
    const dbPath = join(tmpdir(), `vakt-ssrf-audit-${String(Date.now())}.db`);
    const store = new AuditStore(dbPath);
    store.init();

    const proxy = await startAllowlistNetworkProxy({
      allow: ["*"],
      deny: [],
      onDeny: (detail) => {
        store.recordSandboxViolation({
          sessionId: "ssrf-test",
          serverName: "proxy",
          kind: "network",
          detail: `${detail.method} ${detail.host}:${String(detail.port)}`,
          policyRule: detail.rule ?? "network.default-deny",
        });
      },
    });

    const response = await proxyConnectExpectDenied({
      proxyPort: proxy.port,
      connectLine: `CONNECT [::1]:${String(canary.ipv6Port)} HTTP/1.1`,
    });

    expect(response).toContain("403");
    const rows = store.querySandboxViolations({ serverName: "proxy", limit: 10 });
    expect(rows.length).toBeGreaterThan(0);
    expect(canary.ipv6Hits).toBe(0);

    await proxy.close();
    await canary.close();
    rmSync(dbPath, { force: true });
  });

  test("denies hostname resolving to metadata IP, audits, and never hits canary", async () => {
    setOutboundHostnameResolverForTests(() => Promise.resolve("169.254.169.254"));

    const canary = await startCanaryListeners();
    const dbPath = join(tmpdir(), `vakt-ssrf-audit-${String(Date.now())}.db`);
    const store = new AuditStore(dbPath);
    store.init();

    const proxy = await startAllowlistNetworkProxy({
      allow: ["*"],
      deny: [],
      onDeny: (detail) => {
        store.recordSandboxViolation({
          sessionId: "ssrf-test",
          serverName: "proxy",
          kind: "network",
          detail: `${detail.method} ${detail.host}:${String(detail.port)}`,
          policyRule: detail.rule ?? "network.default-deny",
        });
      },
    });

    const response = await proxyConnectExpectDenied({
      proxyPort: proxy.port,
      connectLine: "CONNECT metadata.vendor.example:443 HTTP/1.1",
    });

    expect(response).toContain("403");
    const rows = store.querySandboxViolations({ serverName: "proxy", limit: 10 });
    expect(rows.length).toBeGreaterThan(0);
    expect(canary.ipv4Hits).toBe(0);

    await proxy.close();
    await canary.close();
    rmSync(dbPath, { force: true });
  });

  test("denies DNS rebinding to loopback on connect, audits, and never hits canary", async () => {
    let lookups = 0;
    setOutboundHostnameResolverForTests(() => {
      lookups += 1;
      return Promise.resolve(lookups === 1 ? "93.184.216.34" : "127.0.0.1");
    });

    const canary = await startCanaryListeners();
    const dbPath = join(tmpdir(), `vakt-ssrf-audit-${String(Date.now())}.db`);
    const store = new AuditStore(dbPath);
    store.init();

    const proxy = await startAllowlistNetworkProxy({
      allow: ["*"],
      deny: [],
      onDeny: (detail) => {
        store.recordSandboxViolation({
          sessionId: "ssrf-test",
          serverName: "proxy",
          kind: "network",
          detail: `${detail.method} ${detail.host}:${String(detail.port)}`,
          policyRule: detail.rule ?? "network.default-deny",
        });
      },
    });

    const response = await proxyConnectExpectDenied({
      proxyPort: proxy.port,
      connectLine: `CONNECT rebind.evil.example:443 HTTP/1.1`,
    });

    expect(response).toContain("403");
    expect(lookups).toBeGreaterThanOrEqual(2);
    const rows = store.querySandboxViolations({ serverName: "proxy", limit: 10 });
    expect(rows.length).toBeGreaterThan(0);
    expect(canary.ipv4Hits).toBe(0);

    await proxy.close();
    await canary.close();
    rmSync(dbPath, { force: true });
  });
});