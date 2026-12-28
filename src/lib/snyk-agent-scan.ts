import { spawnSync } from "node:child_process";
import { resolveCommandOnPath } from "./safe-exec";

const DEFAULT_TIMEOUT_MS = 120_000;
const MAX_SUMMARY_LINES = 40;

export type SnykScanOutcome =
  | { ran: true; exitCode: number; summary: string }
  | { ran: false; message: string };

export function runSnykAgentScan(timeoutMs: number = DEFAULT_TIMEOUT_MS): SnykScanOutcome {
  const binary = resolveCommandOnPath("snyk-agent-scan");
  if (!binary) {
    return {
      ran: false,
      message: "snyk-agent-scan not found on PATH — install from https://github.com/snyk/agent-scan",
    };
  }

  const token = process.env["SNYK_TOKEN"];
  if (token === undefined || token.trim().length === 0) {
    return {
      ran: false,
      message: "SNYK_TOKEN is not set — export a Snyk API token to enable the optional scan",
    };
  }

  const result = spawnSync(binary, [], {
    encoding: "utf-8",
    timeout: timeoutMs,
    env: process.env,
    shell: false,
  });

  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  const combined = [stdout, stderr].filter((s) => s.length > 0).join("\n");
  const lines = combined.split("\n").filter((l) => l.trim().length > 0);
  const summary = lines.slice(0, MAX_SUMMARY_LINES).join("\n");

  if (result.error) {
    const msg = result.error instanceof Error ? result.error.message : String(result.error);
    return { ran: false, message: `snyk-agent-scan failed to start: ${msg}` };
  }

  return {
    ran: true,
    exitCode: result.status ?? 1,
    summary: summary.length > 0 ? summary : "(no output)",
  };
}