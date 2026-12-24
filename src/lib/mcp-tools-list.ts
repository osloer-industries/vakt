import { createHash } from "node:crypto";
import type { JsonRpcFrame } from "./schemas";
import { isRecord, readString } from "./type-guards";

export interface McpToolDefinition {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

export function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => sortJsonValue(entry));
  }
  if (!isRecord(value)) return value;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value).toSorted((a, b) => a.localeCompare(b))) {
    sorted[key] = sortJsonValue(value[key]);
  }
  return sorted;
}

function canonicalTool(tool: McpToolDefinition): McpToolDefinition {
  const out: McpToolDefinition = { name: tool.name };
  if (tool.description !== undefined) out.description = tool.description;
  if (tool.inputSchema !== undefined) out.inputSchema = sortJsonValue(tool.inputSchema);
  return out;
}

export function canonicalizeToolsList(tools: McpToolDefinition[]): McpToolDefinition[] {
  return tools
    .map((t) => canonicalTool(t))
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

export function hashToolsList(tools: McpToolDefinition[]): string {
  const canonical = canonicalizeToolsList(tools);
  const payload = JSON.stringify(canonical);
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

function readInputSchema(record: Record<string, unknown>): unknown {
  if ("inputSchema" in record) return record["inputSchema"];
  if ("input_schema" in record) return record["input_schema"];
  return undefined;
}

export function parseMcpToolRecord(record: unknown): McpToolDefinition | null {
  if (!isRecord(record)) return null;
  const name = readString(record, "name");
  if (name === undefined || name.length === 0) return null;
  const description = readString(record, "description");
  const inputSchema = readInputSchema(record);
  return {
    name,
    ...(description === undefined ? {} : { description }),
    ...(inputSchema === undefined ? {} : { inputSchema }),
  };
}

export function extractToolsFromListResult(result: unknown): McpToolDefinition[] {
  if (!isRecord(result)) return [];
  const rawTools = result["tools"];
  if (!Array.isArray(rawTools)) return [];
  const tools: McpToolDefinition[] = [];
  for (const entry of rawTools) {
    const parsed = parseMcpToolRecord(entry);
    if (parsed) tools.push(parsed);
  }
  return tools;
}

export function isToolsListResultFrame(frame: JsonRpcFrame): boolean {
  if (frame.result === undefined) return false;
  return extractToolsFromListResult(frame.result).length > 0
    || (isRecord(frame.result) && Array.isArray(frame.result["tools"]));
}

export function toolsListDriftDetail(
  serverName: string,
  pinnedHash: string,
  liveHash: string,
  tools: McpToolDefinition[],
  pinnedTools: McpToolDefinition[],
): string {
  const pinnedNames = new Set(pinnedTools.map((t) => t.name));
  const liveNames = new Set(tools.map((t) => t.name));
  const added = [...liveNames].filter((n) => !pinnedNames.has(n));
  const removed = [...pinnedNames].filter((n) => !liveNames.has(n));
  const parts = [
    `pinned ${pinnedHash.slice(0, 12)}… vs live ${liveHash.slice(0, 12)}…`,
  ];
  if (added.length) parts.push(`added tools: ${added.join(", ")}`);
  if (removed.length) parts.push(`removed tools: ${removed.join(", ")}`);
  const changedDesc: string[] = [];
  for (const live of tools) {
    const old = pinnedTools.find((t) => t.name === live.name);
    if (!old) continue;
    const oldDesc = old.description ?? "";
    const newDesc = live.description ?? "";
    if (oldDesc !== newDesc) changedDesc.push(live.name);
  }
  if (changedDesc.length) parts.push(`description drift: ${changedDesc.join(", ")}`);
  return `${serverName}: ${parts.join("; ")}`;
}

export function parseToolsListResponseLines(lines: string[]): McpToolDefinition[] {
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (!isRecord(parsed)) continue;
      const id = parsed["id"];
      if (id !== 2 && id !== "2") continue;
      const result = parsed["result"];
      const tools = extractToolsFromListResult(result);
      if (tools.length > 0) return tools;
    } catch {
      // skip malformed line
    }
  }
  return [];
}