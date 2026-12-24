import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import {
  buildPinEntry,
  loadMcpToolsPins,
  mcpToolFromPinSnapshot,
  saveMcpToolsPins,
  upsertServerPin,
} from "./mcp-tools-pins";
import { hashToolsList } from "./mcp-tools-list";
import { createTestTempDir, removeTestTempDir } from "./test-temp";

let tmp: string;
let savedAgentsDir: string | undefined;

describe("mcp tools pins file", () => {
  beforeEach(() => {
    tmp = createTestTempDir("vakt-pins-");
    savedAgentsDir = process.env["AGENTS_DIR"];
    process.env["AGENTS_DIR"] = tmp;
  });
  afterEach(() => {
    removeTestTempDir(tmp);
    if (savedAgentsDir === undefined) delete process.env["AGENTS_DIR"];
    else process.env["AGENTS_DIR"] = savedAgentsDir;
  });

  test("round-trips pin entries", () => {
    const tools = [{ name: "echo", description: "echo" }];
    const file = upsertServerPin({ version: 1, servers: {} }, "srv", tools);
    saveMcpToolsPins(tmp, file);
    const loaded = loadMcpToolsPins(tmp);
    const entry = loaded.servers["srv"];
    expect(entry).toBeDefined();
    expect(entry?.hash).toBe(hashToolsList(tools));
    expect(buildPinEntry(tools).tools[0]?.name).toBe("echo");
  });

  test("mcpToolFromPinSnapshot maps stored fields", () => {
    const tool = mcpToolFromPinSnapshot({
      name: "t",
      description: "d",
      inputSchema: { type: "object" },
    });
    expect(tool).toEqual({ name: "t", description: "d", inputSchema: { type: "object" } });
  });
});