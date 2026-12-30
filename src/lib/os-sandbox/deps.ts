import { existsSync } from "node:fs";
import { resolveExecutable } from "../safe-exec";
import type { AgentConfig } from "../schemas";

export type OsSandboxBackend = "linux-bwrap" | "macos-seatbelt";

export interface OsSandboxBinaries {
  backend: OsSandboxBackend;
  bwrap?: string;
  sandboxExec?: string;
}

export function detectOsSandboxBackend(platform: string = process.platform): OsSandboxBackend | null {
  if (platform === "linux") return "linux-bwrap";
  if (platform === "darwin") return "macos-seatbelt";
  return null;
}

function resolveBwrapPath(agentConfig: AgentConfig): string {
  const configured = agentConfig.runtime?.osSandbox?.bwrap;
  if (configured) {
    if (!existsSync(configured)) {
      throw new Error(`vakt os-sandbox: configured bwrap not found at ${configured}`);
    }
    return configured;
  }
  const bwrap = resolveExecutable("bwrap");
  if (!bwrap) {
    throw new Error(
      "vakt os-sandbox: bubblewrap (bwrap) not found — install bubblewrap or set runtime.osSandbox.bwrap",
    );
  }
  return bwrap;
}

export function resolveOsSandboxBinaries(agentConfig: AgentConfig): OsSandboxBinaries {
  const backend = detectOsSandboxBackend();
  if (!backend) {
    throw new Error(`vakt os-sandbox: unsupported platform ${process.platform}`);
  }

  if (backend === "linux-bwrap") {
    return { backend, bwrap: resolveBwrapPath(agentConfig) };
  }

  const sandboxExec = agentConfig.runtime?.osSandbox?.sandboxExec ?? "/usr/bin/sandbox-exec";
  if (!existsSync(sandboxExec)) {
    throw new Error(`vakt os-sandbox: sandbox-exec not found at ${sandboxExec}`);
  }
  return { backend, sandboxExec };
}