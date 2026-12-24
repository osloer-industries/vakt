import { resolve } from "node:path";
import type { AgentConfig, Policy, StdioServer } from "../schemas";
import type { AuditStore } from "../audit";
import { requireExecutable } from "../safe-exec";
import { buildLinuxBwrapArgv } from "./linux-bwrap";
import { buildMacSandboxArgv } from "./macos-seatbelt";
import { startAllowlistNetworkProxy } from "./network-proxy";
import { resolveOsSandboxBinaries } from "./deps";
import { resolveServerSandboxPolicy } from "./resolve-policy";

export interface OsSandboxSession {
  argv: string[];
  env: Record<string, string>;
  cleanup: () => Promise<void>;
}

function noopCleanup(): void { /* noop */ }

function workspaceForServer(server: StdioServer): string {
  const cwd = server.cwd;
  if (cwd) return resolve(cwd.replace(/^~/, process.env["HOME"] ?? ""));
  return process.cwd();
}

export async function prepareOsSandboxSession(opts: {
  serverName: string;
  server: StdioServer;
  policy: Policy | null;
  agentConfig: AgentConfig;
  store: AuditStore;
  sessionId: string;
}): Promise<OsSandboxSession> {
  const binaries = resolveOsSandboxBinaries(opts.agentConfig);
  const workspace = workspaceForServer(opts.server);
  const sandboxPolicy = resolveServerSandboxPolicy(opts.serverName, opts.policy, workspace);

  const proxy = await startAllowlistNetworkProxy({
    allow: sandboxPolicy.networkAllow,
    deny: sandboxPolicy.networkDeny,
    onDeny: (detail) => {
      opts.store.recordSandboxViolation({
        sessionId: opts.sessionId,
        serverName: opts.serverName,
        kind: "network",
        detail: `${detail.method} ${detail.host}:${String(detail.port)}`,
        ...(detail.rule === undefined ? {} : { policyRule: detail.rule }),
      });
    },
  });

  const command = requireExecutable(opts.server.command);
  const args = opts.server.args ?? [];
  const proxyPort = proxy.port;

  const extraEnv = opts.server.env;
  let argv: string[];
  let localCleanup: () => void = noopCleanup;

  if (binaries.backend === "linux-bwrap") {
    argv = buildLinuxBwrapArgv({
      bwrapPath: binaries.bwrap ?? "bwrap",
      workspaceAbs: workspace,
      policy: sandboxPolicy,
      proxyPort,
      command,
      args,
      ...(extraEnv === undefined ? {} : { extraEnv }),
    }).argv;
  } else {
    const mac = buildMacSandboxArgv({
      sandboxExecPath: binaries.sandboxExec ?? "/usr/bin/sandbox-exec",
      workspaceAbs: workspace,
      policy: sandboxPolicy,
      proxyPort,
      command,
      args,
    });
    argv = mac.argv;
    localCleanup = mac.cleanup;
  }

  const proxyEnv: Record<string, string> = {};
  const proxyUrl = `http://127.0.0.1:${String(proxyPort)}`;
  proxyEnv["HTTP_PROXY"] = proxyUrl;
  proxyEnv["HTTPS_PROXY"] = proxyUrl;
  proxyEnv["NO_PROXY"] = "127.0.0.1,localhost";

  return {
    argv,
    env: { ...proxyEnv, ...opts.server.env },
    cleanup: async () => {
      localCleanup();
      await proxy.close();
    },
  };
}