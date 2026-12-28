import { spawnSync } from "node:child_process";
import type { StdioServer } from "./schemas";
import { envRecord } from "./type-guards";
import { safeSpawnEnv } from "./safe-exec";
import type { McpToolDefinition } from "./mcp-tools-list";
import { parseToolsListResponseLines } from "./mcp-tools-list";

const DEFAULT_TIMEOUT_MS = 15_000;

const INIT_LINE = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "vakt", version: "0.4.0" },
  },
}) + "\n";

const INITIALIZED_LINE = JSON.stringify({
  jsonrpc: "2.0",
  method: "notifications/initialized",
}) + "\n";

const TOOLS_LIST_LINE = JSON.stringify({
  jsonrpc: "2.0",
  id: 2,
  method: "tools/list",
  params: {},
}) + "\n";

export type ToolsListFetchResult =
  | { ok: true; tools: McpToolDefinition[] }
  | { ok: false; reason: string };

export function fetchStdioToolsList(
  server: StdioServer,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): ToolsListFetchResult {
  const stdinPayload = INIT_LINE + INITIALIZED_LINE + TOOLS_LIST_LINE;
  let result;
  try {
    result = spawnSync(server.command, server.args ?? [], {
      input: stdinPayload,
      encoding: "utf-8",
      timeout: timeoutMs,
      shell: false,
      env: { ...safeSpawnEnv(), ...envRecord(), ...server.env },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, reason: `spawn failed: ${msg}` };
  }

  if (result.error) {
    const msg = result.error instanceof Error ? result.error.message : String(result.error);
    return { ok: false, reason: msg };
  }

  const stdout = result.stdout ?? "";
  const tools = parseToolsListResponseLines(stdout.split("\n"));
  if (tools.length === 0) {
    const errText = (result.stderr ?? "").trim();
    const detail = errText.length > 0 ? errText : `exit code ${String(result.status)}`;
    return { ok: false, reason: `no tools/list response (${detail})` };
  }
  return { ok: true, tools };
}