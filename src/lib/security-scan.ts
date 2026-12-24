/**
 * Offline skill & MCP security scanning for `vakt doctor --security`.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readSkillMeta } from "./skills";
import { scanTextSecurity, isBroadAllowedTool } from "./text-security";
import type { AgentConfig, McpConfig, Policy } from "./schemas";
import { isStdioServer } from "./stdio-server";
import { isRecord, mcpServerHasRegistry } from "./type-guards";
import type { McpToolPinSnapshot, McpToolsPinsFile } from "./schemas";
import type { McpToolDefinition } from "./mcp-tools-list";
import { hashToolsList, toolsListDriftDetail } from "./mcp-tools-list";
import { getServerPin } from "./mcp-tools-pins";
import { fetchStdioToolsList } from "./mcp-tools-fetch";

export type SecuritySeverity = "warn" | "error";

export interface SecurityFinding {
  source: "skill" | "mcp" | "mcp-tool" | "mcp-pin";
  name: string;
  code: string;
  detail: string;
  severity: SecuritySeverity;
}

function pushTextHits(
  findings: SecurityFinding[],
  source: SecurityFinding["source"],
  name: string,
  label: string,
  text: string,
): void {
  for (const hit of scanTextSecurity(text)) {
    findings.push({
      source,
      name,
      code: hit.code,
      detail: `${label}: ${hit.detail} (offset ${hit.index})`,
      severity: "warn",
    });
  }
}

function scanSkillDir(skillName: string, skillDir: string): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const meta = readSkillMeta(skillDir);
  if (meta.allowedTools) {
    for (const entry of meta.allowedTools) {
      if (isBroadAllowedTool(entry)) {
        findings.push({
          source: "skill",
          name: skillName,
          code: "broad-allowed-tools",
          detail: `overly broad allowed-tools entry: ${entry}`,
          severity: "warn",
        });
      }
    }
  } else {
    findings.push({
      source: "skill",
      name: skillName,
      code: "unscoped",
      detail: "no allowed-tools declaration",
      severity: "warn",
    });
  }

  const skillMd = join(skillDir, "SKILL.md");
  if (existsSync(skillMd)) {
    const content = readFileSync(skillMd, "utf-8");
    pushTextHits(findings, "skill", skillName, "SKILL.md", content);
  }

  const scriptsDir = join(skillDir, "scripts");
  if (existsSync(scriptsDir)) {
    for (const f of readdirSync(scriptsDir)) {
      const full = join(scriptsDir, f);
      if (statSync(full).isFile()) {
        pushTextHits(findings, "skill", skillName, f, readFileSync(full, "utf-8"));
      }
    }
  }
  return findings;
}

export function collectSkillSecurityFindings(skillsDir: string): SecurityFinding[] {
  if (!existsSync(skillsDir)) return [];
  return readdirSync(skillsDir).flatMap((entry) => {
    const skillPath = join(skillsDir, entry);
    if (!statSync(skillPath).isDirectory()) return [];
    return scanSkillDir(entry, skillPath);
  });
}

function pinSnapshotToTool(snapshot: McpToolPinSnapshot): McpToolDefinition {
  const tool: McpToolDefinition = { name: snapshot.name };
  if (snapshot.description !== undefined) tool.description = snapshot.description;
  if (snapshot.inputSchema !== undefined) tool.inputSchema = snapshot.inputSchema;
  return tool;
}

function scanPinnedToolDescriptions(
  serverName: string,
  tools: McpToolDefinition[],
): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  for (const tool of tools) {
    if (tool.description === undefined) continue;
    pushTextHits(findings, "mcp-tool", `${serverName}/${tool.name}`, "description", tool.description);
  }
  return findings;
}

export function collectPinnedMcpTextFindings(pins: McpToolsPinsFile): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  for (const [serverName, entry] of Object.entries(pins.servers)) {
    findings.push(...scanPinnedToolDescriptions(serverName, entry.tools.map(pinSnapshotToTool)));
  }
  return findings;
}

function readRegistryId(server: unknown): string | undefined {
  if (!isRecord(server)) return undefined;
  const reg = server["registry"];
  return typeof reg === "string" && reg.length > 0 ? reg : undefined;
}

function registryFinding(
  serverName: string,
  detail: string,
  severity: SecuritySeverity,
): SecurityFinding {
  return {
    source: "mcp",
    name: serverName,
    code: "unregistered-mcp",
    detail,
    severity,
  };
}

function approvedListRegistryFinding(
  name: string,
  server: unknown,
  approved: string[],
): SecurityFinding | null {
  const id = readRegistryId(server);
  if (id !== undefined && approved.includes(id)) return null;
  const detail = id
    ? `registry id ${id} is not in configured approvedRegistryIds`
    : "no registry field — server is not from the MCP registry";
  return registryFinding(name, detail, "warn");
}

function policyRegistryFinding(
  name: string,
  server: unknown,
  policy: Policy | null,
): SecurityFinding | null {
  if (policy?.registryPolicy === "registry-only" && !mcpServerHasRegistry(server)) {
    return registryFinding(
      name,
      "no registry field while policy.registryPolicy is registry-only",
      "error",
    );
  }
  if (policy?.registryPolicy === "warn-unverified" && !mcpServerHasRegistry(server)) {
    return registryFinding(name, "no registry field — provenance unknown", "warn");
  }
  return null;
}

export function collectMcpRegistryFindings(
  mcpConfig: McpConfig,
  policy: Policy | null,
  agentConfig: AgentConfig,
): SecurityFinding[] {
  const approved = agentConfig.mcp?.approvedRegistryIds;
  const useApprovedList = approved !== undefined && approved.length > 0;

  return Object.entries(mcpConfig).flatMap(([name, server]) => {
    if (useApprovedList) {
      const hit = approvedListRegistryFinding(name, server, approved);
      return hit ? [hit] : [];
    }
    const hit = policyRegistryFinding(name, server, policy);
    return hit ? [hit] : [];
  });
}

export function collectToolsListDriftFindings(
  mcpConfig: McpConfig,
  pins: McpToolsPinsFile,
): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  for (const [name, server] of Object.entries(mcpConfig)) {
    if (!isStdioServer(server)) continue;
    const pin = getServerPin(pins, name);
    if (!pin) {
      findings.push({
        source: "mcp-pin",
        name,
        code: "tools-list-unpinned",
        detail: "no tools/list pin on record — run vakt sync to pin after approval",
        severity: "warn",
      });
      continue;
    }

    const live = fetchStdioToolsList(server);
    if (!live.ok) {
      findings.push({
        source: "mcp-pin",
        name,
        code: "tools-list-check-skipped",
        detail: `could not refresh tools/list locally: ${live.reason}`,
        severity: "warn",
      });
      continue;
    }

    const liveHash = hashToolsList(live.tools);
    if (liveHash !== pin.hash) {
      findings.push({
        source: "mcp-pin",
        name,
        code: "tools-list-drift",
        detail: toolsListDriftDetail(
          name,
          pin.hash,
          liveHash,
          live.tools,
          pin.tools.map(pinSnapshotToTool),
        ),
        severity: "warn",
      });
    }
  }
  return findings;
}

export function collectOfflineSecurityFindings(input: {
  skillsDir: string;
  mcpConfig: McpConfig;
  policy: Policy | null;
  agentConfig: AgentConfig;
  pins: McpToolsPinsFile;
}): SecurityFinding[] {
  return [
    ...collectSkillSecurityFindings(input.skillsDir),
    ...collectPinnedMcpTextFindings(input.pins),
    ...collectMcpRegistryFindings(input.mcpConfig, input.policy, input.agentConfig),
  ];
}