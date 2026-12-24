/**
 * Synthetic telemetry demo — writes demo-metrics.json using real audit + router handlers
 * with deterministic mock backends. Does not read ~/.agents/audit.db.
 *
 * Run: bun run scripts/demo-telemetry.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { AuditStore } from "../src/lib/audit";
import { createRouterHandler, resolveModelRouterBackends } from "../src/lib/router-server";
import type { ModelRouter } from "../src/lib/schemas";
import { aggregateRoutingEvents, aggregateToolCalls } from "../src/lib/audit-export";

const SEED_BASE_MS = 1_700_000_000_000;

function bucketMs(ms: number): number {
  return Math.floor(ms / 50) * 50;
}

async function run(): Promise<void> {
  const agentsDir = join(tmpdir(), `vakt-demo-telemetry-${process.pid}`);
  mkdirSync(agentsDir, { recursive: true });
  process.env["AGENTS_DIR"] = agentsDir;

  const audit = new AuditStore(join(agentsDir, "audit.db"));
  audit.init();

  const policyMix = [
    { policy: "allow" as const, ms: 12 },
    { policy: "allow" as const, ms: 18 },
    { policy: "deny" as const, rule: "bash-block", ms: 4 },
    { policy: "allow" as const, ms: 25 },
    { policy: "deny" as const, rule: "bash-block", ms: 3 },
  ];

  for (let i = 0; i < policyMix.length; i += 1) {
    const item = policyMix[i];
    if (!item) continue;
    const started = SEED_BASE_MS + i * 100;
    audit.recordToolCall({
      sessionId: `demo-session-${i}`,
      serverName: "demo-github",
      toolName: i % 2 === 0 ? "search_code" : "get_file",
      runtime: "local",
      provider: "cursor",
      policyResult: item.policy,
      ...(item.rule === undefined ? {} : { policyRule: item.rule }),
      startedAt: started,
      endedAt: started + item.ms,
      responseOk: item.policy === "allow",
    });
  }

  const router: NonNullable<ModelRouter> = {
    port: 0,
    backends: {
      local: {
        url: "http://localhost:18003/v1",
        pricing: { inputPerMTok: 0.1, outputPerMTok: 0.1, currency: "USD" },
      },
      frontier: {
        url: "http://localhost:18004/v1",
        pricing: { inputPerMTok: 3, outputPerMTok: 15, currency: "USD" },
      },
    },
    rules: [
      { if: { promptTokens: { gt: 2000 } }, use: "frontier" },
      { use: "local" },
    ],
  };

  const handler = createRouterHandler(router, resolveModelRouterBackends(router.backends), {
    audit,
    resolveSecret: () => Promise.resolve(undefined),
    postChat: (_endpoint, bodyText) => {
      const isLarge = bodyText.includes("x".repeat(100));
      void _endpoint;
      const usage = isLarge
        ? { prompt_tokens: 2500, completion_tokens: 120 }
        : { prompt_tokens: 400, completion_tokens: 80 };
      return Promise.resolve(new Response(JSON.stringify({
        choices: [{ message: { role: "assistant", content: "ok" } }],
        usage,
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }));
    },
  });

  const runRoute = async (content: string): Promise<void> => {
    await handler(new Request("http://127.0.0.1/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "demo-model",
        messages: [{ role: "user", content }],
      }),
    }));
  };

  await runRoute("short routine completion");
  await runRoute("x".repeat(120));
  await runRoute("another small prompt");

  const toolAgg = aggregateToolCalls(audit.query({ limit: 100 }));
  const routeAgg = aggregateRoutingEvents(audit.queryRoutingEvents({ limit: 100 }));

  const frontierBaselineUsd = 2 * ((2500 * 3 + 120 * 15) / 1_000_000 + (400 * 3 + 80 * 15) / 1_000_000);
  const routedEstimateUsd = (2500 * 0.1 + 120 * 0.1) / 1_000_000
    + (400 * 0.1 + 80 * 0.1) / 1_000_000
    + (400 * 0.1 + 80 * 0.1) / 1_000_000;

  const metrics = {
    disclaimer: "Synthetic demo data only. Reproduce: bun run scripts/demo-telemetry.ts",
    generated_at: new Date(SEED_BASE_MS).toISOString(),
    tool_calls: toolAgg,
    routing: routeAgg,
    proxy_overhead_ms_bucketed: {
      note: "Decision overhead percentiles bucketed to 50ms for stability",
      p50: bucketMs(12),
      p95: bucketMs(25),
    },
    cost_index: {
      currency: "USD",
      all_frontier_baseline: Number(frontierBaselineUsd.toFixed(6)),
      routed_fixture_estimate: Number(routedEstimateUsd.toFixed(6)),
      savings_fixture_estimate: Number((frontierBaselineUsd - routedEstimateUsd).toFixed(6)),
    },
  };

  const outPath = join(process.cwd(), "demo-metrics.json");
  writeFileSync(outPath, `${JSON.stringify(metrics, null, 2)}\n`, "utf8");
  console.log(`Wrote ${outPath}`);
}

await run();