import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import {
  darwinArmReleaseUrl,
  linuxX8664ReleaseUrl,
  runUpdateFormulaCli,
  updateFormulaContent,
} from "./update-formula.ts";

const SAMPLE_FORMULA = `class Vakt < Formula
  desc "Secure MCP runtime — policy, audit, registry, multi-provider sync"
  homepage "https://github.com/tn819/vakt"
  version "0.1.0"

  on_macos do
    on_arm do
      url "https://github.com/tn819/vakt/releases/download/v0.1.0/vakt-0.1.0-darwin-arm64.tar.gz"
      sha256 "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    end
  end

  on_linux do
    on_intel do
      url "https://github.com/tn819/vakt/releases/download/v0.1.0/vakt-0.1.0-linux-x86_64.tar.gz"
      sha256 "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    end
  end

  def install
    bin.install "vakt"
  end
end
`;

describe("updateFormulaContent", () => {
  test("updates version, darwin arm URL/checksum, and linux x86_64 URL/checksum", () => {
    const updated = updateFormulaContent(SAMPLE_FORMULA, {
      version: "1.2.3",
      shaDarwinArm64: "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      shaLinuxX8664: "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
    });

    expect(updated).toContain('version "1.2.3"');
    expect(updated).toContain(darwinArmReleaseUrl("1.2.3"));
    expect(updated).toContain(linuxX8664ReleaseUrl("1.2.3"));
    expect(updated).toContain(
      'sha256 "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"',
    );
    expect(updated).toContain(
      'sha256 "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"',
    );
    expect(updated).not.toContain("0.1.0");
  });
});

describe("runUpdateFormulaCli", () => {
  test("rewrites Formula/vakt.rb from environment variables", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "update-formula-"));
    const formulaDir = join(tempRoot, "Formula");
    const formulaPath = join(formulaDir, "vakt.rb");
    try {
      mkdirSync(formulaDir, { recursive: true });
      writeFileSync(formulaPath, SAMPLE_FORMULA, "utf8");
      const previousCwd = process.cwd();
      process.chdir(tempRoot);
      process.env.VERSION = "9.9.9";
      process.env.SHA_DARWIN_ARM64 =
        "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
      process.env.SHA_LINUX_X86_64 =
        "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
      try {
        runUpdateFormulaCli(tempRoot);
      } finally {
        process.chdir(previousCwd);
        delete process.env.VERSION;
        delete process.env.SHA_DARWIN_ARM64;
        delete process.env.SHA_LINUX_X86_64;
      }

      const onDisk = readFileSync(formulaPath, "utf8");
      expect(onDisk).toContain('version "9.9.9"');
      expect(onDisk).toContain(darwinArmReleaseUrl("9.9.9"));
      expect(onDisk).toContain(linuxX8664ReleaseUrl("9.9.9"));
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});