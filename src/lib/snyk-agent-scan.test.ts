import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runSnykAgentScan } from "./snyk-agent-scan";
import { withEmptyPathAndNoSnykToken, withPathAndSnykToken } from "./test-env";
import { createTestTempDir, removeTestTempDir } from "./test-temp";

describe("runSnykAgentScan", () => {
  test("returns graceful message when binary and token are absent", () => {
    withEmptyPathAndNoSnykToken(() => {
      const result = runSnykAgentScan(1_000);
      expect(result.ran).toBe(false);
      if (!result.ran) expect(result.message.length).toBeGreaterThan(0);
    });
  });

  let binDir: string;
  beforeEach(() => {
    binDir = createTestTempDir("vakt-snyk-bin-");
  });
  afterEach(() => removeTestTempDir(binDir));

  test("runs stub binary when PATH and SNYK_TOKEN are set", () => {
    const stub = join(binDir, "snyk-agent-scan");
    writeFileSync(stub, "#!/bin/sh\nprintf 'scan ok\\n'\nexit 0\n", { mode: 0o755 });
    chmodSync(stub, 0o755);
    withPathAndSnykToken(binDir, "test-token", () => {
      const result = runSnykAgentScan(5_000);
      expect(result.ran).toBe(true);
      if (result.ran) {
        expect(result.exitCode).toBe(0);
        expect(result.summary).toContain("scan ok");
      }
    });
  });
});