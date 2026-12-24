/**
 * Offline skill & MCP security scanning for `vakt doctor --security`.
 */

import { join } from "node:path";
import { readSkillMeta } from "./skills";
import { scanTextSecurity, isBroadAllowedTool } from "./text-security";
import type { AgentConfig, McpConfig, Policy } from "./schemas";
import { isStdioServer } from "./stdio-server";
import type { McpToolsPinsFile } from "./schemas";
import type { McpToolDefinition } from "./mcp-tools-list";
import { hashToolsList, toolsListDriftDetail } from "./mcp-tools-list";
import { getServerPin, mcpToolFromPinSnapshot } from "./mcp-tools-pins";
import { fetchStdioToolsList } from "./mcp-tools-fetch";
import { mcpRegistryProvenanceIssue } from "./mcp-registry-scan";
import { readUtf8FileOrSkip, readdirOrEmpty } from "./fs-safe";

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

  const skillMdContent = readUtf8FileOrSkip(join(skillDir, "SKILL.md"));
  if (skillMdContent !== undefined) {
    pushTextHits(findings, "skill", skillName, "SKILL.md", skillMdContent);
  }

  const scriptsDir = join(skillDir, "scripts");
  for (const entry of readdirOrEmpty(scriptsDir)) {
    if (!entry.isFile()) continue;
    const content = readUtf8FileOrSkip(join(scriptsDir, entry.name));
    if (content === undefined) continue;
    pushTextHits(findings, "skill", skillName, entry.name, content);
  }
  return findings;
}

export function collectSkillSecurityFindings(skillsDir: string): SecurityFinding[] {
  return readdirOrEmpty(skillsDir).flatMap((entry) => {
    if (!entry.isDirectory()) return [];
    return scanSkillDir(entry.name, join(skillsDir, entry.name));
  });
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
    findings.push(
      ...scanPinnedToolDescriptions(serverName, entry.tools.map(mcpToolFromPinSnapshot)),
    );
  }
  return findings;
}

export function collectMcpRegistryFindings(
  mcpConfig: McpConfig,
  policy: Policy | null,
  agentConfig: AgentConfig,
): SecurityFinding[] {
  const approved = agentConfig.mcp?.approvedRegistryIds;
  return Object.entries(mcpConfig).flatMap(([name, server]) => {
    const hit = mcpRegistryProvenanceIssue(name, server, policy, approved);
    if (!hit) return [];
    return [
      {
        source: "mcp" as const,
        name,
        code: hit.code,
        detail: hit.detail,
        severity: hit.severity,
      },
    ];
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
          pin.tools.map(mcpToolFromPinSnapshot),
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