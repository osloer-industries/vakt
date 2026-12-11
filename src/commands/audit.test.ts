import { describe, it, expect } from "bun:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "bun";
import type { ToolCallRow } from "../lib/schemas";
import { buildAuditExportOutput } from "./audit";

const SAMPLE_ROWS: ToolCallRow[] = [];

describe("buildAuditExportOutput", () => {
  it("returns pretty JSON when compression is disabled", async () => {
    const out = await buildAuditExportOutput(SAMPLE_ROWS, false);
    expect(out).toBe(JSON.stringify(SAMPLE_ROWS, null, 2));
  });
});

const VAKT = join(dirname(fileURLToPath(import.meta.url)), "../vakt.sh");

function minimalPathExtra(): string {
  const bunDir = dirname(process.execPath);
  return `${bunDir}:/usr/bin:/bin`;
}

function runAuditExport(extraEnv: Record<string, string>, ...args: string[]) {
  const home = mkdtempSync(join(tmpdir(), "vakt-audit-export-"));
  const result = spawnSync([VAKT, "audit", "export", ...args], {
    env: {
      ...process.env,
      HOME: home,
      AGENTS_DIR: join(home, ".agents"),
      AGENTS_SECRETS_BACKEND: "env",
      PATH: minimalPathExtra(),
      ...extraEnv,
    },
  });
  rmSync(home, { recursive: true, force: true });
  return {
    status: result.exitCode,
    stdout: new TextDecoder().decode(result.stdout),
    stderr: new TextDecoder().decode(result.stderr),
  };
}

function writeMockRtk(mode: "success" | "fail-compress"): string {
  const dir = mkdtempSync(join(tmpdir(), "mock-rtk-"));
  const script = `#!/usr/bin/env bash
case "$1" in
  --version)
    exit 0
    ;;
  compress)
    input=$(cat)
    ${mode === "fail-compress" ? "exit 1" : 'printf "MOCK_RTK:%s" "$input"'}
    ;;
  *)
    exit 1
    ;;
esac
`;
  writeFileSync(join(dir, "rtk"), script, { mode: 0o755 });
  chmodSync(join(dir, "rtk"), 0o755);
  return dir;
}

describe("audit export --compress-rtk CLI", () => {
  it("prints RTK output when a mock rtk succeeds", () => {
    const rtkDir = writeMockRtk("success");
    const r = runAuditExport({ PATH: `${rtkDir}:${minimalPathExtra()}` }, "--compress-rtk");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("MOCK_RTK:");
    rmSync(rtkDir, { recursive: true, force: true });
  });

  it("falls back when rtk is absent", () => {
    const r = runAuditExport({}, "--compress-rtk");
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("[]");
  });

  it("falls back to deduplication when rtk compress fails", () => {
    const rtkDir = writeMockRtk("fail-compress");
    const r = runAuditExport({ PATH: `${rtkDir}:${minimalPathExtra()}` }, "--compress-rtk");
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("[]");
    rmSync(rtkDir, { recursive: true, force: true });
  });
});