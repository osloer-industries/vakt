import { describe, expect, test } from "bun:test";
import { runSnykAgentScan } from "./snyk-agent-scan";

describe("runSnykAgentScan", () => {
  test("returns graceful message when binary and token are absent", () => {
    const pathKey = process.platform === "win32" ? "Path" : "PATH";
    const savedPath = process.env[pathKey];
    const savedToken = process.env["SNYK_TOKEN"];
    process.env[pathKey] = "";
    delete process.env["SNYK_TOKEN"];
    try {
      const result = runSnykAgentScan(1_000);
      expect(result.ran).toBe(false);
      if (!result.ran) expect(result.message.length).toBeGreaterThan(0);
    } finally {
      if (savedPath === undefined) delete process.env[pathKey];
      else process.env[pathKey] = savedPath;
      if (savedToken === undefined) delete process.env["SNYK_TOKEN"];
      else process.env["SNYK_TOKEN"] = savedToken;
    }
  });
});