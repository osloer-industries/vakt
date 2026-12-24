import { describe, it, expect, beforeEach } from "bun:test";
import { join } from "node:path";
import { rmSync } from "node:fs";
import { AuditStore } from "./audit";
import { expectEnv } from "./test-assert";
import { createRouterHandler, resolveModelRouterBackends } from "./router-server";
import type { ModelRouter } from "./schemas";
import { resetOtelForTests, initOtel, shutdownOtel } from "./otel";

const DB = join(expectEnv("AGENTS_DIR"), "router-server-test.db");

const ROUTER: NonNullable<ModelRouter> = {
  port: 4000,
  backends: {
    primary: {
      url: "http://localhost:18001/v1",
      pricing: { inputPerMTok: 1, outputPerMTok: 2, currency: "USD" },
    },
    fallback: { url: "http://localhost:18002/v1" },
  },
  rules: [
  ],
};

describe("createRouterHandler", () => {
  let audit: AuditStore;

  beforeEach(async () => {
    try { rmSync(DB); } catch { /* ok */ }
    audit = new AuditStore(DB);
    audit.init();
    await resetOtelForTests();
  });

  it("returns usage-bearing JSON and records audit tokens", async () => {
    ROUTER.rules = [{ use: "primary" }];
    const backends = resolveModelRouterBackends(ROUTER.backends);
    const handler = createRouterHandler(ROUTER, backends, {
      audit,
      resolveSecret: () => Promise.resolve(undefined),
      postChat: () => Promise.resolve(new Response(JSON.stringify({
        usage: { prompt_tokens: 12, completion_tokens: 4 },
        choices: [{ message: { role: "assistant", content: "ok" } }],
      }), { status: 200, headers: { "Content-Type": "application/json" } })),
    });

    const res = await handler(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-test", messages: [{ role: "user", content: "hi" }] }),
    }));

    expect(res.status).toBe(200);
    const rows = audit.queryRoutingEvents({ limit: 1 });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.input_tokens).toBe(12);
    expect(rows[0]?.output_tokens).toBe(4);
  });

  it("falls back to second backend on 502", async () => {
    ROUTER.rules = [{ use: ["primary", "fallback"] }];
    const backends = resolveModelRouterBackends(ROUTER.backends);
    let calls = 0;
    const handler = createRouterHandler(ROUTER, backends, {
      audit,
      resolveSecret: () => Promise.resolve(undefined),
      postChat: () => {
        calls += 1;
        if (calls === 1) {
          return Promise.resolve(new Response("err", { status: 502 }));
        }
        return Promise.resolve(new Response(JSON.stringify({
          usage: { prompt_tokens: 1, completion_tokens: 1 },
          choices: [],
        }), { status: 200, headers: { "Content-Type": "application/json" } }));
      },
    });

    const res = await handler(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "m", messages: [{ role: "user", content: "x" }] }),
    }));

    expect(res.status).toBe(200);
    expect(res.headers.get("X-Vakt-Backend")).toBe("fallback");
    expect(res.headers.get("X-Vakt-Fallback-From")).toBe("primary");
    expect(calls).toBe(2);
  });
});

describe("OTel router spans via HTTP exporter", () => {
  it("posts protobuf without prompt content in payload", async () => {
    await resetOtelForTests();
    const bodies: Uint8Array[] = [];
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: async (req) => {
        if (req.method === "POST" && req.url.includes("/v1/traces")) {
          bodies.push(new Uint8Array(await req.arrayBuffer()));
          return new Response(new Uint8Array());
        }
        return new Response("", { status: 404 });
      },
    });

    await initOtel({
      enabled: true,
      protocol: "http/protobuf",
      endpoint: `http://127.0.0.1:${server.port}/v1/traces`,
    });

    const { recordRouteSpan, recordToolCallSpan } = await import("./otel");
    const now = Date.now();
    recordToolCallSpan({
      serverName: "s", toolName: "t", runtime: "local", policyResult: "allow",
      provider: "cursor", sessionId: "sess", startedAt: now - 2, endedAt: now, ok: true,
    });
    recordRouteSpan({
      startedAt: now - 1,
      endedAt: now,
      ok: true,
      providerName: "primary",
      model: "gpt-test",
      backend: "primary",
      inputTokens: 5,
      outputTokens: 2,
      rule: 0,
    });

    await shutdownOtel();
    await server.stop(true);

    expect(bodies.length).toBeGreaterThan(0);
    const combined = new TextDecoder("latin1").decode(
      Buffer.concat(bodies.map((b) => Buffer.from(b))),
    );
    expect(combined).toContain("gen_ai.operation.name");
    expect(combined).toContain("gen_ai.usage.input_tokens");
    expect(combined).toContain("vakt.tool");
    expect(combined).not.toContain("secret user payload");
    expect(combined).not.toContain('"messages"');
  });
});