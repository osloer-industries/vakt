import { describe, it, expect } from "bun:test";
import {
  compressViaRtkCli,
  deduplicateRepeatedLines,
  isRtkAvailable,
  rtkWrap,
} from "./rtk";

describe("RTK Integration", () => {
  describe("isRtkAvailable", () => {
    it("returns a boolean when the rtk probe completes", async () => {
      try {
        const result = await isRtkAvailable();
        expect(typeof result).toBe("boolean");
      } catch (err) {
        expect(err).toBeInstanceOf(Error);
      }
    });
  });

  describe("rtkWrap", () => {
    it("executes command and returns output", async () => {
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

  describe("deduplicateRepeatedLines", () => {
    it("collapses consecutive duplicate lines", () => {
      const input = "line1\nline1\nline1\nline2";
      const result = deduplicateRepeatedLines(input);
      expect(result).toContain("[repeated 3 times]");
      expect(result).toContain("line2");
    });

    it("handles empty input", () => {
      expect(deduplicateRepeatedLines("")).toBe("");
    });
  });

  describe("compressViaRtkCli", () => {
    it("throws when rtk compress is unavailable", async () => {
      let available = false;
      try {
        available = await isRtkAvailable();
      } catch {
        available = false;
      }
      if (!available) {
        let threw = false;
        try {
          await compressViaRtkCli("data");
        } catch {
          threw = true;
        }
        expect(threw).toBe(true);
        return;
      }
      const out = await compressViaRtkCli("hello");
      expect(typeof out).toBe("string");
    });
  });
});