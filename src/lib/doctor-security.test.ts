import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  printSecurityFindings,
  runDoctorSecurityScan,
  runDoctorSnykScan,
  securityFindingsToWarnings,
  securityHasErrors,
} from "./doctor-security";
import type { SecurityFinding } from "./security-scan";
import { createTestTempDir, removeTestTempDir } from "./test-temp";

let tmp: string;
let savedAgentsDir: string | undefined;

describe("doctor-security helpers", () => {
  test("securityHasErrors is true only for error severity", () => {
    const findings: SecurityFinding[] = [
      { source: "skill", name: "a", code: "unscoped", detail: "d", severity: "warn" },
      { source: "mcp", name: "b", code: "x", detail: "d", severity: "error" },
    ];
    expect(securityHasErrors(findings)).toBe(true);
    expect(securityFindingsToWarnings(findings).length).toBe(2);
  });

  test("printSecurityFindings logs grouped output", () => {
    const logs: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    };
    try {
      printSecurityFindings([
        { source: "skill", name: "s", code: "unscoped", detail: "no tools", severity: "warn" },
      ]);
      expect(logs.some((l) => l.includes("Skills"))).toBe(true);
      expect(logs.some((l) => l.includes("unscoped"))).toBe(true);
    } finally {
      console.log = original;
    }
  });

  test("printSecurityFindings reports clean state", () => {
    const logs: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    };
    try {
      printSecurityFindings([]);
      expect(logs.some((l) => l.includes("No skill/MCP security issues"))).toBe(true);
    } finally {
      console.log = original;
    }
  });
});

describe("runDoctorSecurityScan", () => {
  beforeEach(() => {
    tmp = createTestTempDir("vakt-doc-sec-");
    savedAgentsDir = process.env["AGENTS_DIR"];
    process.env["AGENTS_DIR"] = tmp;
    mkdirSync(join(tmp, "skills"), { recursive: true });
    writeFileSync(
      join(tmp, "config.json"),
      JSON.stringify({
        paths: { code: tmp, documents: tmp, vault: tmp },
        providers: ["claude"],
        secretsBackend: "env",
      }),
    );
    writeFileSync(join(tmp, "mcp-config.json"), JSON.stringify({}));
    writeFileSync(
      join(tmp, "policy.json"),
      JSON.stringify({ version: "1", default: "allow", registryPolicy: "allow-unverified" }),
    );
  });
  afterEach(() => {
    removeTestTempDir(tmp);
    if (savedAgentsDir === undefined) delete process.env["AGENTS_DIR"];
    else process.env["AGENTS_DIR"] = savedAgentsDir;
  });

  test("returns warnings array for clean agents dir", () => {
    const result = runDoctorSecurityScan();
    expect(Array.isArray(result.warnings)).toBe(true);
    expect(result.strict).toBe(false);
  });
});

describe("runDoctorSnykScan", () => {
  test("adds warning when scan cannot run", () => {
    const pathKey = process.platform === "win32" ? "Path" : "PATH";
    const savedPath = process.env[pathKey];
    const savedToken = process.env["SNYK_TOKEN"];
    process.env[pathKey] = "";
    delete process.env["SNYK_TOKEN"];
    try {
      const result = runDoctorSnykScan();
      expect(result.warnings.length).toBeGreaterThan(0);
      expect(result.strict).toBe(false);
    } finally {
      if (savedPath === undefined) delete process.env[pathKey];
      else process.env[pathKey] = savedPath;
      if (savedToken === undefined) delete process.env["SNYK_TOKEN"];
      else process.env["SNYK_TOKEN"] = savedToken;
    }
  });
});