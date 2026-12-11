import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { isRtkAvailable, rtkWrap, compressWithRtk, rtkLineDeduplication } from "./rtk";

describe("RTK Integration", () => {
  let priorPath: string | undefined;

  beforeEach(() => {
    priorPath = process.env.PATH;
    process.env.PATH = `${dirname(process.execPath)}:/usr/bin:/bin`;
  });

  afterEach(() => {
    process.env.PATH = priorPath;
  });

  describe("isRtkAvailable", () => {
    it("returns false when rtk is not on PATH", async () => {
      const result = await isRtkAvailable();
      expect(result).toBe(false);
    });
  });

  describe("rtkWrap", () => {
    it("executes command and returns output without rtk", async () => {
      const result = await rtkWrap({
        command: "echo",
        args: ["hello"],
      });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("hello");
    });

    it("handles commands with non-zero exit codes", async () => {
      const result = await rtkWrap({
        command: "false",
      });

      expect(result.exitCode).toBe(1);
    });
  });

  describe("rtkLineDeduplication", () => {
    it("collapses consecutive duplicate lines", () => {
      const input = "line1\nline1\nline1\nline2";
      expect(rtkLineDeduplication(input)).toContain("[repeated 3 times]");
    });

    it("handles empty input", () => {
      expect(rtkLineDeduplication("")).toBe("");
    });
  });

  describe("compressWithRtk", () => {
    it("deduplicates when RTK is unavailable", async () => {
      const input = "line1\nline1\nline2";
      const result = await compressWithRtk(input);
      expect(result).toContain("[repeated 2 times]");
    });
  });
});

describe("RTK with mock binary on PATH", () => {
  let rtkDir: string;
  let priorPath: string | undefined;

  beforeEach(() => {
    priorPath = process.env.PATH;
    rtkDir = mkdtempSync(join(tmpdir(), "mock-rtk-lib-"));
    writeFileSync(
      join(rtkDir, "rtk"),
      `#!/usr/bin/env bash
case "$1" in
  --version) exit 0 ;;
  compress) cat; printf 'compressed'; exit 0 ;;
  wrap) shift; shift; exec "$@" ;;
  *) exit 1 ;;
esac
`,
      { mode: 0o755 },
    );
    chmodSync(join(rtkDir, "rtk"), 0o755);
    process.env.PATH = `${rtkDir}:${dirname(process.execPath)}:/usr/bin:/bin`;
  });

  afterEach(() => {
    process.env.PATH = priorPath;
    rmSync(rtkDir, { recursive: true, force: true });
  });

  it("isRtkAvailable returns true for mock rtk", async () => {
    await expect(isRtkAvailable()).resolves.toBe(true);
  });

  it("compressWithRtk uses rtk stdout on success", async () => {
    const result = await compressWithRtk("payload");
    expect(result).toBe("payloadcompressed");
  });
});