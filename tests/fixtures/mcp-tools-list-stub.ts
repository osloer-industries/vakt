/**
 * Minimal stdio MCP stub for unit tests: prints initialize + tools/list responses.
 */
const responses = [
  {
    jsonrpc: "2.0",
    id: 1,
    result: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      serverInfo: { name: "vakt-test-stub", version: "1.0.0" },
    },
  },
  {
    jsonrpc: "2.0",
    id: 2,
    result: {
      tools: [{ name: "stub_tool", description: "fixture tool" }],
    },
  },
];
for (const frame of responses) {
  console.log(JSON.stringify(frame));
}