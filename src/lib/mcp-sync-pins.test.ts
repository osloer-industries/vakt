import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { join } from "node:path";
import { pinMcpToolsOnSync } from "./mcp-sync-pins";
import { loadMcpToolsPins } from "./mcp-tools-pins";
import { createTestTempDir, removeTestTempDir } from "./test-temp";
import type { McpConfig } from "./schemas";
import { fileURLToPath } from "node:url";

const stubScript = join(fileURLToPath(new URL("../../tests/fixtures/mcp-tools-list-stub.ts", import.meta.url)));

let tmp: string;

describe("pinMcpToolsOnSync", () => {
  beforeEach(() => {
    tmp = createTestTempDir("vakt-pin-sync-");
  });
  afterEach(() => removeTestTempDir(tmp));

  test("pins stdio servers that respond to tools/list", () => {
    const mcp: McpConfig = {
      stub: { command: "bun", args: [stubScript], global: true },
      remote: { transport: "http", url: "https://example.com/mcp", global: true },
    };
    const result = pinMcpToolsOnSync(tmp, mcp);
    expect(result.pinned).toEqual(["stub"]);
    expect(result.skipped.some((s) => s.name === "remote")).toBe(true);
    const pins = loadMcpToolsPins(tmp);
    expect(pins.servers["stub"]?.tools[0]?.name).toBe("stub_tool");
  });
});