import { describe, expect, test } from "bun:test";
import { mcpRegistryProvenanceIssue } from "./mcp-registry-scan";
import type { Policy } from "./schemas";

const basePolicy: Policy = {
  version: "1",
  default: "allow",
  registryPolicy: "warn-unverified",
};

describe("mcpRegistryProvenanceIssue", () => {
  test("approved list requires registry id in list", () => {
    const server = { command: "node", args: [], global: true as const };
    const hit = mcpRegistryProvenanceIssue("local", server, basePolicy, ["io.github/foo/server"]);
    expect(hit?.code).toBe("unregistered-mcp");
  });

  test("registry-only is an error without registry field", () => {
    const server = { command: "node", args: [], global: true as const };
    const policy: Policy = { ...basePolicy, registryPolicy: "registry-only" };
    const hit = mcpRegistryProvenanceIssue("local", server, policy);
    expect(hit?.severity).toBe("error");
    expect(hit?.code).toBe("unregistered-mcp");
  });

  test("warn-unverified emits unverified code", () => {
    const server = { command: "node", args: [], global: true as const };
    const hit = mcpRegistryProvenanceIssue("local", server, basePolicy);
    expect(hit?.code).toBe("unverified");
    expect(hit?.severity).toBe("warn");
  });
});