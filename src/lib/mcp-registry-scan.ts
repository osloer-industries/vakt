import type { Policy } from "./schemas";
import { mcpServerHasRegistry, isRecord } from "./type-guards";

export type RegistryProvenanceHit = {
  code: "unregistered-mcp" | "unverified";
  detail: string;
  severity: "warn" | "error";
};

function readRegistryId(server: unknown): string | undefined {
  if (!isRecord(server)) return undefined;
  const reg = server["registry"];
  return typeof reg === "string" && reg.length > 0 ? reg : undefined;
}

export function mcpRegistryProvenanceIssue(
  serverName: string,
  server: unknown,
  policy: Policy | null,
  approvedRegistryIds?: string[],
): RegistryProvenanceHit | null {
  if (approvedRegistryIds !== undefined && approvedRegistryIds.length > 0) {
    const id = readRegistryId(server);
    if (id !== undefined && approvedRegistryIds.includes(id)) return null;
    const detail = id
      ? `registry id ${id} is not in configured approvedRegistryIds`
      : "no registry field — server is not from the MCP registry";
    return { code: "unregistered-mcp", detail, severity: "warn" };
  }

  if (policy?.registryPolicy === "registry-only" && !mcpServerHasRegistry(server)) {
    return {
      code: "unregistered-mcp",
      detail: "no registry field while policy.registryPolicy is registry-only",
      severity: "error",
    };
  }

  if (policy?.registryPolicy === "warn-unverified" && !mcpServerHasRegistry(server)) {
    return {
      code: "unverified",
      detail:
        "no registry field — provenance unknown (set policy.registryPolicy to allow-unverified to silence)",
      severity: "warn",
    };
  }

  return null;
}