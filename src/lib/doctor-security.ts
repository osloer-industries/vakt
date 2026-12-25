import { join } from "node:path";
import type { AgentConfig, McpConfig, Policy, McpToolsPinsFile } from "./schemas";
import type { SecurityFinding } from "./security-scan";
import {
  collectOfflineSecurityFindings,
  collectToolsListDriftFindings,
} from "./security-scan";
import { loadMcpToolsPins } from "./mcp-tools-pins";
import { loadAgentConfig, loadMcpConfig, AGENTS_DIR } from "./config";
import { loadPolicy } from "./policy";
import { runSnykAgentScan } from "./snyk-agent-scan";

const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;

function icon(severity: SecurityFinding["severity"]): string {
  return severity === "error" ? red("✗") : yellow("⚠");
}

export function printSecurityFindings(findings: SecurityFinding[]): void {
  if (findings.length === 0) {
    console.log(`  \x1b[32m✓\x1b[0m  No skill/MCP security issues found\n`);
    return;
  }

  const groups: Array<{ title: string; filter: SecurityFinding["source"][] }> = [
    { title: "Skills", filter: ["skill"] },
    { title: "MCP registry", filter: ["mcp"] },
    { title: "MCP tool text (pinned)", filter: ["mcp-tool"] },
    { title: "MCP tools/list pins", filter: ["mcp-pin"] },
  ];

  for (const group of groups) {
    const items = findings.filter((f) => group.filter.includes(f.source));
    if (items.length === 0) continue;
    console.log(`\n  ${bold(group.title)}`);
    for (const f of items) {
      console.log(`  ${icon(f.severity)}  ${bold(f.name)}  ${f.code}  ${f.detail}`);
    }
  }
  console.log();
}

export function securityFindingsToWarnings(findings: SecurityFinding[]): string[] {
  return findings.map((f) => `[${f.source}] ${f.name} (${f.code}): ${f.detail}`);
}

export function securityHasErrors(findings: SecurityFinding[]): boolean {
  return findings.some((f) => f.severity === "error");
}

export function gatherDoctorSecurityFindings(input: {
  skillsDir: string;
  mcpConfig: McpConfig;
  policy: Policy | null;
  agentConfig: AgentConfig;
  pins: McpToolsPinsFile;
}): SecurityFinding[] {
  return [
    ...collectOfflineSecurityFindings(input),
    ...collectToolsListDriftFindings(input.mcpConfig, input.pins),
  ];
}

export function runDoctorSecurityScan(): { warnings: string[]; strict: boolean } {
  console.log(`\n${bold("── Security scan (offline) ─────────────────────────────────────")}`);
  const agentConfig = loadAgentConfig();
  const mcpConfig = loadMcpConfig();
  const policy = loadPolicy();
  const pins = loadMcpToolsPins(AGENTS_DIR);
  const findings = gatherDoctorSecurityFindings({
    skillsDir: join(AGENTS_DIR, "skills"),
    mcpConfig,
    policy,
    agentConfig,
    pins,
  });
  printSecurityFindings(findings);
  return {
    warnings: securityFindingsToWarnings(findings),
    strict: securityHasErrors(findings),
  };
}

export function runDoctorSnykScan(): { warnings: string[]; strict: boolean } {
  console.log(bold("── Snyk agent scan (optional) ──────────────────────────────────"));
  const snyk = runSnykAgentScan();
  const warnings: string[] = [];
  let strict = false;
  if (snyk.ran) {
    console.log(dim(snyk.summary));
    if (snyk.exitCode !== 0) {
      warnings.push(`snyk-agent-scan exited with code ${snyk.exitCode}`);
      strict = true;
    }
  } else {
    console.log(`  ${yellow("⚠")}  ${snyk.message}`);
    warnings.push(snyk.message);
  }
  console.log();
  return { warnings, strict };
}