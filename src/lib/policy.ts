import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AGENTS_DIR, expandHome } from "./config";
import {
  PolicySchema,
  type Policy,
  type PolicyResult,
  type PolicyServerRules,
  type SandboxRules,
  type ToolPermission,
} from "./schemas";

export function loadPolicy(): Policy | null {
  const path = join(AGENTS_DIR, "policy.json");
  if (!existsSync(path)) return null;
  return PolicySchema.parse(JSON.parse(readFileSync(path, "utf-8")));
}

export function loadMergedPolicy(agentsDir: string): Policy | null {
  const remotePath = join(agentsDir, "policy.remote.json");
  const localPath = join(agentsDir, "policy.json");

  let remote: Policy | null = null;
  let local: Policy | null = null;

  if (existsSync(remotePath)) {
    try {
      const raw: unknown = JSON.parse(readFileSync(remotePath, "utf-8"));
      const result = PolicySchema.safeParse(raw);
      if (result.success) remote = result.data;
    } catch { /* ignore */ }
  }

  if (existsSync(localPath)) {
    try {
      const raw: unknown = JSON.parse(readFileSync(localPath, "utf-8"));
      const result = PolicySchema.safeParse(raw);
      if (result.success) local = result.data;
    } catch { /* ignore */ }
  }

  if (remote && local) return mergePolicies(remote, local);
  return remote ?? local ?? null;
}

const POLICY_META_KEY = "_meta";

export function mergePolicies(remote: Policy, local: Policy): Policy {
  const lockedKeys = new Set(remote[POLICY_META_KEY]?.lockedKeys ?? []);

  const merged: Record<string, unknown> = { ...remote };

  for (const [key, value] of Object.entries(local)) {
    if (key === POLICY_META_KEY) continue; // Never override _meta from local
    if (lockedKeys.has(key)) continue; // Locked by remote

    if (key === "servers") {
      merged["servers"] = mergeServers(
        remote.servers ?? {},
        local.servers ?? {},
      );
    } else if (key === "sandboxDefaults") {
      merged["sandboxDefaults"] = mergeSandboxRules(
        remote.sandboxDefaults,
        local.sandboxDefaults,
      );
    } else {
      merged[key] = value;
    }
  }

  // Re-parse to ensure type safety
  const result = PolicySchema.safeParse(merged);
  return result.success ? result.data : remote; // Fall back to remote if merge produces invalid policy
}

function mergeStringListField(
  remote: string[] | undefined,
  local: string[] | undefined,
): string[] | undefined {
  if (local === undefined && remote === undefined) return undefined;
  return uniqueSortedStrings([...new Set(remote ?? []), ...new Set(local ?? [])]);
}

type FsRuleMap = NonNullable<SandboxRules["read"]>;

function normalizeFsRules(layer: FsRuleMap | undefined): FsRuleMap | undefined {
  if (!layer) return undefined;
  const normalized: FsRuleMap = {};
  if (layer.allow !== undefined) normalized.allow = layer.allow;
  if (layer.deny !== undefined) normalized.deny = layer.deny;
  return Object.keys(normalized).length > 0 ? normalized : undefined;
}

function mergeFsRules(
  remote: FsRuleMap | undefined,
  local: FsRuleMap | undefined,
): FsRuleMap | undefined {
  if (!remote && !local) return undefined;
  const allow = mergeStringListField(remote?.allow, local?.allow);
  const deny = mergeStringListField(remote?.deny, local?.deny);
  if (allow === undefined && deny === undefined) return undefined;
  const merged: { allow?: string[]; deny?: string[] } = {};
  if (allow !== undefined) merged.allow = allow;
  if (deny !== undefined) merged.deny = deny;
  return merged;
}

function mergeSandboxRules(
  remote: PolicyServerRules["sandbox"],
  local: PolicyServerRules["sandbox"],
): PolicyServerRules["sandbox"] {
  if (!remote && !local) return undefined;
  const read = mergeFsRules(normalizeFsRules(remote?.read), normalizeFsRules(local?.read));
  const write = mergeFsRules(normalizeFsRules(remote?.write), normalizeFsRules(local?.write));
  const network = mergeFsRules(normalizeFsRules(remote?.network), normalizeFsRules(local?.network));
  const merged: NonNullable<PolicyServerRules["sandbox"]> = {};
  if (read) merged.read = read;
  if (write) merged.write = write;
  if (network) merged.network = network;
  return Object.keys(merged).length > 0 ? merged : undefined;
}

function mergeServerToolRules(
  remoteCfg: PolicyServerRules,
  localCfg: PolicyServerRules,
): PolicyServerRules {
  const rTools = remoteCfg.tools ?? {};
  const lTools = localCfg.tools ?? {};

  const mergedTools: { allow?: string[]; deny?: string[] } = {
    ...(rTools.allow === undefined ? {} : { allow: rTools.allow }),
    ...(rTools.deny === undefined ? {} : { deny: rTools.deny }),
  };

  if (lTools.allow !== undefined || rTools.allow !== undefined) {
    mergedTools.allow = uniqueSortedStrings([...new Set(rTools.allow ?? []), ...new Set(lTools.allow ?? [])]);
  }

  if (lTools.deny !== undefined || rTools.deny !== undefined) {
    mergedTools.deny = uniqueSortedStrings([...new Set(rTools.deny ?? []), ...new Set(lTools.deny ?? [])]);
  }

  const mergedSandbox = mergeSandboxRules(remoteCfg.sandbox, localCfg.sandbox);

  return {
    ...remoteCfg,
    tools: mergedTools,
    ...(mergedSandbox === undefined ? {} : { sandbox: mergedSandbox }),
  };
}

function mergeServers(
  remoteServers: Record<string, PolicyServerRules>,
  localServers: Record<string, PolicyServerRules>
): Record<string, PolicyServerRules> {
  const merged = { ...remoteServers };
  for (const [name, localCfg] of Object.entries(localServers)) {
    const remoteCfg = merged[name];
    if (remoteCfg === undefined) {
      merged[name] = localCfg;
      continue;
    }
    merged[name] = mergeServerToolRules(remoteCfg, localCfg);
  }
  return merged;
}

function uniqueSortedStrings(values: string[]): string[] {
  const copy = [...new Set(values)];
  copy.sort((a, b) => a.localeCompare(b));
  return copy;
}

const GLOB_REGEX_ESCAPE = new Set([".", "+", "^", "$", "{", "}", "(", ")", "|", "[", "]", "\\"]);

/** Convert a simple glob pattern (only * as wildcard) to a RegExp. */
function globToRegex(pattern: string): RegExp {
  let escaped = "";
  for (const ch of pattern) {
    if (ch === "*") {
      escaped += ".*";
    } else if (GLOB_REGEX_ESCAPE.has(ch)) {
      escaped += "\\" + ch;
    } else {
      escaped += ch;
    }
  }
  return new RegExp(`^${escaped}$`);
}

export interface CheckResult {
  result: PolicyResult;
  matchedRule?: string;
}

type ToolRules = NonNullable<PolicyServerRules["tools"]>;
type PathRules = NonNullable<PolicyServerRules["paths"]>;

function matchToolPattern(patterns: string[] | undefined, toolName: string): string | undefined {
  return patterns?.find((p) => globToRegex(p).test(toolName));
}

function matchPathPattern(patterns: string[] | undefined, filePath: string): string | undefined {
  return patterns?.find((p) => filePath.startsWith(expandHome(p)));
}

function denyToolHit(
  tools: ToolRules | undefined,
  toolName: string,
  rulePrefix: string,
): CheckResult | null {
  if (!tools) return null;
  const denied = matchToolPattern(tools.deny, toolName);
  return denied ? { result: "deny", matchedRule: `${rulePrefix}.tools.deny["${denied}"]` } : null;
}

function permissionMatchesTool(permission: ToolPermission, toolName: string): boolean {
  if (permission.tool === toolName) return true;
  return globToRegex(permission.tool).test(toolName);
}

function denyAgentToolHit(
  permissions: ToolPermission[] | undefined,
  toolName: string,
): CheckResult | null {
  if (!permissions) return null;
  const denied = permissions.find((p) => permissionMatchesTool(p, toolName));
  return denied
    ? { result: "deny", matchedRule: `tools.deny["${denied.tool}"]` }
    : null;
}

function allowAgentToolHit(
  permissions: ToolPermission[] | undefined,
  toolName: string,
): CheckResult | null {
  if (!permissions) return null;
  const allowed = permissions.find((p) => permissionMatchesTool(p, toolName));
  return allowed
    ? { result: "allow", matchedRule: `tools.allow["${allowed.tool}"]` }
    : null;
}

function allowToolHit(
  tools: ToolRules | undefined,
  toolName: string,
  rulePrefix: string,
): CheckResult | null {
  if (!tools) return null;
  const allowed = matchToolPattern(tools.allow, toolName);
  return allowed ? { result: "allow", matchedRule: `${rulePrefix}.tools.allow["${allowed}"]` } : null;
}

function denyPathHit(
  paths: PathRules | undefined,
  filePath: string,
  rulePrefix: string,
): CheckResult | null {
  if (!paths) return null;
  const denied = matchPathPattern(paths.deny, filePath);
  return denied ? { result: "deny", matchedRule: `${rulePrefix}.paths.deny["${denied}"]` } : null;
}

function allowPathHit(
  paths: PathRules | undefined,
  filePath: string,
  rulePrefix: string,
): CheckResult | null {
  if (!paths) return null;
  const allowed = matchPathPattern(paths.allow, filePath);
  return allowed ? { result: "allow", matchedRule: `${rulePrefix}.paths.allow["${allowed}"]` } : null;
}

export class PolicyEngine {
  constructor(private readonly policy: Policy) {}

  private scopedServerRules(serverName: string): Array<[PolicyServerRules | undefined, string]> {
    const specific = this.policy.servers?.[serverName];
    const wildcard = this.policy.servers?.["*"];
    return [
      [specific, `servers.${serverName}`],
      [wildcard, `servers["*"]`],
    ];
  }

  /** Claude Code / agent tool permissions from `policy.tools` (not MCP server tools). */
  checkAgentTool(toolName: string): CheckResult {
    const tools = this.policy.tools;
    const denyHit = denyAgentToolHit(tools?.deny, toolName);
    if (denyHit) return denyHit;
    const allowHit = allowAgentToolHit(tools?.allow, toolName);
    if (allowHit) return allowHit;
    return { result: this.policy.default, matchedRule: `default["${this.policy.default}"]` };
  }

  checkTool(serverName: string, toolName: string): CheckResult {
    for (const [rules, prefix] of this.scopedServerRules(serverName)) {
      const hit = denyToolHit(rules?.tools, toolName, prefix);
      if (hit) return hit;
    }
    for (const [rules, prefix] of this.scopedServerRules(serverName)) {
      const hit = allowToolHit(rules?.tools, toolName, prefix);
      if (hit) return hit;
    }
    return { result: this.policy.default, matchedRule: `default["${this.policy.default}"]` };
  }

  checkPath(serverName: string, filePath: string): CheckResult {
    for (const [rules, prefix] of this.scopedServerRules(serverName)) {
      const hit = denyPathHit(rules?.paths, filePath, prefix);
      if (hit) return hit;
    }
    for (const [rules, prefix] of this.scopedServerRules(serverName)) {
      const hit = allowPathHit(rules?.paths, filePath, prefix);
      if (hit) return hit;
    }
    return { result: this.policy.default, matchedRule: `default["${this.policy.default}"]` };
  }

  get registryPolicy() { return this.policy.registryPolicy ?? "allow-unverified"; }
}
