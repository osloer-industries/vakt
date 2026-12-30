import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { expandHome } from "../config";
import type { Policy, SandboxRules } from "../schemas";
import { SandboxRulesSchema } from "../schemas";
import { uniqueSortedStrings } from "./strings";

export interface ResolvedSandboxPolicy {
  readAllow: string[];
  readDeny: string[];
  writeAllow: string[];
  writeDeny: string[];
  networkAllow: string[];
  networkDeny: string[];
}

function emptyRules(): ResolvedSandboxPolicy {
  return {
    readAllow: [],
    readDeny: [],
    writeAllow: [],
    writeDeny: [],
    networkAllow: [],
    networkDeny: [],
  };
}

function mergeRuleLists(
  base: ResolvedSandboxPolicy,
  layer: SandboxRules | undefined,
  workspaceAbs: string,
): ResolvedSandboxPolicy {
  if (!layer) return base;
  const expand = (p: string) => expandSandboxPath(p, workspaceAbs);
  return {
    readAllow: uniqueSortedStrings([
      ...base.readAllow,
      ...(layer.read?.allow ?? []).map(expand),
    ]),
    readDeny: uniqueSortedStrings([
      ...base.readDeny,
      ...(layer.read?.deny ?? []).map(expand),
    ]),
    writeAllow: uniqueSortedStrings([
      ...base.writeAllow,
      ...(layer.write?.allow ?? []).map(expand),
    ]),
    writeDeny: uniqueSortedStrings([
      ...base.writeDeny,
      ...(layer.write?.deny ?? []).map(expand),
    ]),
    networkAllow: uniqueSortedStrings([
      ...base.networkAllow,
      ...(layer.network?.allow ?? []),
    ]),
    networkDeny: uniqueSortedStrings([
      ...base.networkDeny,
      ...(layer.network?.deny ?? []),
    ]),
  };
}

/** Expand `~`, `{{workspace}}`, and resolve to absolute paths for filesystem rules. */
export function expandSandboxPath(pattern: string, workspaceAbs: string): string {
  let out = pattern.replaceAll("{{workspace}}", workspaceAbs);
  out = expandHome(out);
  if (out.includes("*")) return out;
  try {
    return realpathSync(resolve(out));
  } catch {
    return resolve(out);
  }
}

export function defaultSandboxRules(workspaceAbs: string): SandboxRules {
  const ws = workspaceAbs.endsWith("/") ? workspaceAbs.slice(0, -1) : workspaceAbs;
  return SandboxRulesSchema.parse({
    read: {
      allow: ["/usr/**", "/lib/**", "/lib64/**", "/bin/**", "/sbin/**", "/etc/**", `${ws}/**`],
    },
    write: {
      allow: [`${ws}/**`],
    },
    network: {
      allow: [],
    },
  });
}

export function resolveServerSandboxPolicy(
  serverName: string,
  policy: Policy | null,
  workspaceAbs: string,
): ResolvedSandboxPolicy {
  const defaults = defaultSandboxRules(workspaceAbs);
  let merged = mergeRuleLists(emptyRules(), defaults, workspaceAbs);

  if (!policy) return merged;

  const globalDefaults = policy.sandboxDefaults;
  merged = mergeRuleLists(merged, globalDefaults, workspaceAbs);

  const wildcard = policy.servers?.["*"]?.sandbox;
  merged = mergeRuleLists(merged, wildcard, workspaceAbs);

  const specific = policy.servers?.[serverName]?.sandbox;
  merged = mergeRuleLists(merged, specific, workspaceAbs);

  return merged;
}