import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { connect, createServer, type Server } from "node:net";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { AuditStore } from "../audit";
import { startAllowlistNetworkProxy, type AllowlistNetworkProxy } from "./network-proxy";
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

type DeniedConnectHarness = {
  store: AuditStore;
  proxy: AllowlistNetworkProxy;
  canary: Canary;
};

async function withDeniedConnectHarness(
  run: (harness: DeniedConnectHarness) => Promise<void>,
): Promise<void> {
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
  try {
    await run({ store, proxy, canary });
  } finally {
    await proxy.close();
    await canary.close();
    rmSync(dbPath, { force: true });
  }
}

async function expectProxyDeniesConnect(opts: {
  connectLine: string | ((canary: Canary) => string);
  canaryKind: "ipv4" | "ipv6";
  afterResponse?: (harness: DeniedConnectHarness) => void;
}): Promise<void> {
  await withDeniedConnectHarness(async (harness) => {
    const connectLine =
      typeof opts.connectLine === "function" ? opts.connectLine(harness.canary) : opts.connectLine;
    const response = await proxyConnectExpectDenied({
      proxyPort: harness.proxy.port,
      connectLine,
    });
    expect(response).toContain("403");
    const rows = harness.store.querySandboxViolations({ serverName: "proxy", limit: 10 });
    expect(rows.length).toBeGreaterThan(0);
    if (opts.canaryKind === "ipv4") {
      expect(harness.canary.ipv4Hits).toBe(0);
    } else {
      expect(harness.canary.ipv6Hits).toBe(0);
    }
    opts.afterResponse?.(harness);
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
    await expectProxyDeniesConnect({
      connectLine: (canary) => `CONNECT [::1]:${String(canary.ipv6Port)} HTTP/1.1`,
      canaryKind: "ipv6",
    });
  });

  test("denies hostname resolving to metadata IP, audits, and never hits canary", async () => {
    setOutboundHostnameResolverForTests(() => Promise.resolve("169.254.169.254"));
    await expectProxyDeniesConnect({
      connectLine: "CONNECT metadata.vendor.example:443 HTTP/1.1",
      canaryKind: "ipv4",
    });
  });

  test("denies DNS rebinding to loopback on connect, audits, and never hits canary", async () => {
    let lookups = 0;
    setOutboundHostnameResolverForTests(() => {
      lookups += 1;
      return Promise.resolve(lookups === 1 ? "93.184.216.34" : "127.0.0.1");
    });
    await expectProxyDeniesConnect({
      connectLine: "CONNECT rebind.evil.example:443 HTTP/1.1",
      canaryKind: "ipv4",
      afterResponse: () => {
        expect(lookups).toBeGreaterThanOrEqual(2);
      },
    });
  });
});