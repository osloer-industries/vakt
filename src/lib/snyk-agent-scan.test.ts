import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runSnykAgentScan } from "./snyk-agent-scan";
import { createTestTempDir, removeTestTempDir } from "./test-temp";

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

  let binDir: string;
  beforeEach(() => {
    binDir = createTestTempDir("vakt-snyk-bin-");
  });
  afterEach(() => removeTestTempDir(binDir));

  test("runs stub binary when PATH and SNYK_TOKEN are set", () => {
    const pathKey = process.platform === "win32" ? "Path" : "PATH";
    const savedPath = process.env[pathKey];
    const savedToken = process.env["SNYK_TOKEN"];
    const stub = join(binDir, "snyk-agent-scan");
    writeFileSync(stub, "#!/bin/sh\nprintf 'scan ok\\n'\nexit 0\n", { mode: 0o755 });
    chmodSync(stub, 0o755);
    process.env[pathKey] = `${binDir}${process.platform === "win32" ? ";" : ":"}${savedPath ?? ""}`;
    process.env["SNYK_TOKEN"] = "test-token";
    try {
      const result = runSnykAgentScan(5_000);
      expect(result.ran).toBe(true);
      if (result.ran) {
        expect(result.exitCode).toBe(0);
        expect(result.summary).toContain("scan ok");
      }
    } finally {
      if (savedPath === undefined) delete process.env[pathKey];
      else process.env[pathKey] = savedPath;
      if (savedToken === undefined) delete process.env["SNYK_TOKEN"];
      else process.env["SNYK_TOKEN"] = savedToken;
    }
  });
});