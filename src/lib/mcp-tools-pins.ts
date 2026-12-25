import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeUtf8FileAtomic } from "./atomic-write";
import { userPathRoots } from "./safe-input";
import {
  McpToolsPinsFileSchema,
  type McpToolsPinEntry,
  type McpToolsPinsFile,
  type McpToolPinSnapshot,
} from "./schemas";
import { parseJsonUnknown } from "./type-guards";
import type { McpToolDefinition } from "./mcp-tools-list";
import { canonicalizeToolsList, hashToolsList } from "./mcp-tools-list";

const PINS_FILENAME = "mcp-tools-pins.json";

export function mcpToolsPinsPath(agentsDir: string): string {
  return join(agentsDir, PINS_FILENAME);
}

export function loadMcpToolsPins(agentsDir: string): McpToolsPinsFile {
  const path = mcpToolsPinsPath(agentsDir);
  if (!existsSync(path)) {
    return { version: 1, servers: {} };
  }
  const raw = parseJsonUnknown(readFileSync(path, "utf-8"));
  return McpToolsPinsFileSchema.parse(raw);
}

export function saveMcpToolsPins(agentsDir: string, file: McpToolsPinsFile): void {
  const path = mcpToolsPinsPath(agentsDir);
  const roots = userPathRoots(agentsDir);
  writeUtf8FileAtomic(path, `${JSON.stringify(file, null, 2)}\n`, roots);
}

function snapshotFromTools(tools: McpToolDefinition[]): McpToolPinSnapshot[] {
  return canonicalizeToolsList(tools).map((t) => ({
    name: t.name,
    ...(t.description === undefined ? {} : { description: t.description }),
    ...(t.inputSchema === undefined ? {} : { inputSchema: t.inputSchema }),
  }));
}

export function mcpToolFromPinSnapshot(snapshot: McpToolPinSnapshot): McpToolDefinition {
  const tool: McpToolDefinition = { name: snapshot.name };
  if (snapshot.description !== undefined) tool.description = snapshot.description;
  if (snapshot.inputSchema !== undefined) tool.inputSchema = snapshot.inputSchema;
  return tool;
}

export function buildPinEntry(tools: McpToolDefinition[]): McpToolsPinEntry {
  const hash = hashToolsList(tools);
  return {
    hash,
    pinnedAt: new Date().toISOString(),
    tools: snapshotFromTools(tools),
  };
}

export function upsertServerPin(
  file: McpToolsPinsFile,
  serverName: string,
  tools: McpToolDefinition[],
): McpToolsPinsFile {
  return {
    ...file,
    servers: {
      ...file.servers,
      [serverName]: buildPinEntry(tools),
    },
  };
}

export function getServerPin(file: McpToolsPinsFile, serverName: string): McpToolsPinEntry | undefined {
  return file.servers[serverName];
}