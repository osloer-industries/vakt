import type { McpConfig } from "./schemas";
import { isStdioServer } from "./stdio-server";
import { fetchStdioToolsList } from "./mcp-tools-fetch";
import { loadMcpToolsPins, saveMcpToolsPins, upsertServerPin } from "./mcp-tools-pins";

export interface PinSyncResult {
  pinned: string[];
  skipped: Array<{ name: string; reason: string }>;
}

export function pinMcpToolsOnSync(agentsDir: string, mcpConfig: McpConfig): PinSyncResult {
  let file = loadMcpToolsPins(agentsDir);
  const pinned: string[] = [];
  const skipped: PinSyncResult["skipped"] = [];

  for (const [name, server] of Object.entries(mcpConfig)) {
    if (!isStdioServer(server)) {
      skipped.push({ name, reason: "not a stdio MCP server" });
      continue;
    }
    const live = fetchStdioToolsList(server);
    if (!live.ok) {
      skipped.push({ name, reason: live.reason });
      continue;
    }
    file = upsertServerPin(file, name, live.tools);
    pinned.push(name);
  }

  if (pinned.length > 0) {
    saveMcpToolsPins(agentsDir, file);
  }

  return { pinned, skipped };
}