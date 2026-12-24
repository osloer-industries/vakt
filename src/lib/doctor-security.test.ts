import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  gatherDoctorSecurityFindings,
  printSecurityFindings,
  runDoctorSnykScan,
  securityFindingsToWarnings,
  securityHasErrors,
} from "./doctor-security";
import type { SecurityFinding } from "./security-scan";
import { createTestTempDir, removeTestTempDir } from "./test-temp";
import type { AgentConfig, McpToolsPinsFile, Policy } from "./schemas";

let tmp: string;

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

describe("gatherDoctorSecurityFindings", () => {
  beforeEach(() => {
    tmp = createTestTempDir("vakt-doc-sec-");
    mkdirSync(join(tmp, "skills"), { recursive: true });
  });
  afterEach(() => removeTestTempDir(tmp));

  test("returns empty findings for clean skills dir and no MCP config", () => {
    const policy: Policy = { version: "1", default: "allow", registryPolicy: "allow-unverified" };
    const agentConfig: AgentConfig = {
      paths: { code: tmp, documents: tmp, vault: tmp },
      providers: ["claude"],
      secretsBackend: "env",
    };
    const pins: McpToolsPinsFile = { version: 1, servers: {} };
    const findings = gatherDoctorSecurityFindings({
      skillsDir: join(tmp, "skills"),
      mcpConfig: {},
      policy,
      agentConfig,
      pins,
    });
    expect(findings).toEqual([]);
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