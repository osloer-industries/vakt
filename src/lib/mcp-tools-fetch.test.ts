import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchStdioToolsList } from "./mcp-tools-fetch";

const stubScript = join(
  fileURLToPath(new URL("../../tests/fixtures/mcp-tools-list-stub.ts", import.meta.url)),
);

describe("fetchStdioToolsList", () => {
  test("parses tools from stub MCP server", () => {
    const result = fetchStdioToolsList({
      command: "bun",
      args: [stubScript],
      global: true,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.tools).toEqual([{ name: "stub_tool", description: "fixture tool" }]);
    }
  });

  test("returns reason when command fails", () => {
    const result = fetchStdioToolsList({
      command: "__vakt_no_such_command__",
      args: [],
      global: true,
    }, 1_000);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.length).toBeGreaterThan(0);
  });
});