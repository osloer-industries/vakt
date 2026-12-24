import type { Command } from "commander";
import { loadAgentConfig } from "../lib/config";
import type { ModelRouter } from "../lib/schemas";
import { selectBackend } from "../lib/router";
import { AuditStore } from "../lib/audit";
import { resolveSecretRefs } from "../lib/secrets";
import { initOtel, shutdownOtel } from "../lib/otel";
import { postModelRouterJson } from "../lib/outbound-http";
import {
  createRouterHandler,
  resolveModelRouterBackends,
} from "../lib/router-server";

const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
const cyan = (s: string) => `\x1b[36m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
const ok = (s: string) => console.log(`  ${green("✓")}  ${s}`);
const info = (s: string) => console.log(`  ${cyan("→")}  ${s}`);

async function resolveSecretRef(ref: string): Promise<string | undefined> {
  const { resolved, missing } = await resolveSecretRefs(ref);
  if (missing.length > 0) return undefined;
  return resolved;
}

export function registerRoute(program: Command): void {
  program
    .command("route")
    .description("Start OpenAI-compatible model router proxy")
    .option("--port <number>", "Proxy port (default: 4000 or config)")
    .option("--test", "Test routing logic without starting server")
    .option("--tokens <number>", "Test: simulate prompt token count")
    .option("--tools <number>", "Test: simulate tool count")
    .option("--has-code", "Test: simulate code detection")
    .option("--has-math", "Test: simulate math detection")
    .action(async (opts: {
      test?: boolean;
      port?: string;
      tokens?: string;
      tools?: string;
      hasCode?: boolean;
      hasMath?: boolean;
    }) => {
      const config = loadAgentConfig();
      const routerConfig = config.modelRouter;

      if (opts.test) {
        testRouting(config, opts);
        return;
      }

      if (!routerConfig) {
        console.error("Model router not configured. Add modelRouter to ~/.agents/config.json");
        process.exit(1);
      }

      const port = opts.port ? Number.parseInt(opts.port, 10) : routerConfig.port;
      const backends = routerConfig.backends ?? {};
      let resolvedBackends;
      try {
        resolvedBackends = resolveModelRouterBackends(backends);
      } catch (e) {
        console.error(
          `Invalid model-router backend URL: ${e instanceof Error ? e.message : String(e)}`,
        );
        process.exit(1);
      }

      console.log(bold("Starting vakt model router..."));
      info(`Port: ${port}`);
      info(`Backends: ${Object.keys(backends).join(", ") || "none configured"}`);
      info(`Rules: ${routerConfig.rules?.length || 0} configured`);

      await initOtel(config.otel);

      const audit = new AuditStore();
      audit.init();

      const handler = createRouterHandler(routerConfig, resolvedBackends, {
        postChat: postModelRouterJson,
        audit,
        resolveSecret: resolveSecretRef,
      });

      const server = Bun.serve({
        port,
        fetch: handler,
      });

      ok(`Router listening on http://localhost:${server.port}/v1`);
      info("Press Ctrl+C to stop");

      process.on("SIGINT", () => {
        void shutdownOtel().finally(() => process.exit(0));
      });

      await new Promise(() => {});
    });
}

function testRouting(
  config: { modelRouter?: ModelRouter },
  opts: { tokens?: string; tools?: string; hasCode?: boolean; hasMath?: boolean },
): void {
  console.log(bold("Testing routing logic...\n"));

  const routerConfig = config.modelRouter;
  if (!routerConfig) {
    console.error("Model router not configured.");
    process.exit(1);
  }

  const signals = {
    promptTokens: opts.tokens ? Number.parseInt(opts.tokens, 10) : 1000,
    toolCount: opts.tools ? Number.parseInt(opts.tools, 10) : 0,
    hasCode: opts.hasCode || false,
    hasMath: opts.hasMath || false,
  };

  console.log("Signals:");
  console.log(`  promptTokens: ${signals.promptTokens}`);
  console.log(`  toolCount: ${signals.toolCount}`);
  console.log(`  hasCode: ${signals.hasCode}`);
  console.log(`  hasMath: ${signals.hasMath}`);
  console.log();

  const result = selectBackend(routerConfig, signals);

  if (result.backend) {
    console.log(`${green("✓")}  Routed to: ${bold(result.backend)}`);
    if (result.matchedRule !== undefined) {
      console.log(`   Matched rule #${result.matchedRule}`);
    }
  } else {
    console.log(`${yellow("⚠")}  No backend matched`);
  }
}