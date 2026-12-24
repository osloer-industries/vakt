import type { Command } from "commander";
import { loadMcpConfig, loadAgentConfig } from "../lib/config";
import { loadPolicy } from "../lib/policy";
import { AuditStore } from "../lib/audit";
import { initOtel, shutdownOtel } from "../lib/otel";
import { createProxy } from "../daemon/proxy";
import { randomUUID } from "node:crypto";
import { requireStdioServer } from "../lib/stdio-server";
import { envRecord } from "../lib/type-guards";
import { getRuntimeForServer } from "../lib/runtime";
import { prepareOsSandboxSession } from "../lib/os-sandbox/wrap-stdio";
import { safeSpawnEnv } from "../lib/safe-exec";

async function drainReadableStream(
  stream: ReadableStream<Uint8Array>,
  onChunk: (chunk: Uint8Array) => void,
): Promise<void> {
  const reader = stream.getReader();
  try {
    const pump = async (): Promise<void> => {
      const { done, value } = await reader.read();
      if (done) return;
      if (value !== undefined) onChunk(value);
      return pump();
    };
    await pump();
  } finally {
    reader.releaseLock();
  }
}

export function registerProxy(program: Command): void {
  program
    .command("proxy <server>")
    .description("Run as MCP stdio proxy for a server (called by provider configs — not invoked directly)")
    .action(async (serverName: string) => {
      const mcpConfig   = loadMcpConfig();
      const agentConfig = loadAgentConfig();
      const policy      = loadPolicy();
      const server      = requireStdioServer(serverName, mcpConfig[serverName]);

      const store = new AuditStore();
      store.init();
      await initOtel(agentConfig.otel?.endpoint);

      const sessionId = randomUUID();
      const provider = process.env["VAKT_PROVIDER"];
      const runtime = getRuntimeForServer(serverName, agentConfig);
      const proxy = createProxy({
        serverName, policy, store,
        sessionId,
        runtime,
        ...(provider === undefined ? {} : { provider }),
      });

      let sandboxCleanup: (() => Promise<void>) | undefined;
      let spawnArgv = [server.command, ...(server.args ?? [])];
      let spawnEnv: Record<string, string> = { ...envRecord(), ...server.env };

      if (runtime === "os-sandbox") {
        const session = await prepareOsSandboxSession({
          serverName,
          server,
          policy,
          agentConfig,
          store,
          sessionId,
        });
        spawnArgv = session.argv;
        spawnEnv = safeSpawnEnv({ ...spawnEnv, ...session.env });
        sandboxCleanup = session.cleanup;
      }

      const proc = Bun.spawn(spawnArgv, {
        stdin: "pipe", stdout: "pipe", stderr: "pipe",
        env: spawnEnv,
      });

      const procStdin = proc.stdin;
      if (procStdin === null || procStdin === undefined) {
        process.stderr.write(`vakt: failed to open stdin for server '${serverName}'\n`);
        process.exit(1);
      }

      process.stdin.on("data", (data: Buffer) => {
        const { forward, denied } = proxy.interceptRequest(data);
        denied.forEach((d) => process.stdout.write(d));
        if (forward.length > 0) void procStdin.write(forward);
      });
      process.stdin.on("end", () => { void procStdin.end(); });

      const stdoutDone = drainReadableStream(proc.stdout, (chunk) => {
        proxy.interceptResponse(chunk);
        process.stdout.write(chunk);
      });

      void drainReadableStream(proc.stderr, (chunk) => { process.stderr.write(chunk); });

      void proc.exited.then(async (code) => {
        await stdoutDone;
        if (sandboxCleanup) await sandboxCleanup();
        await shutdownOtel();
        process.exit(code ?? 0);
      });
    });
}