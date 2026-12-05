import { existsSync, readFileSync, writeFileSync, mkdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { expandHome, loadProviders } from "./config";
import { resolveProviderInstructionsPath } from "./instructions";
import { HookConfigSchema, type HookConfig, type Policy, type ToolPermission } from "./schemas";
import { serializeToolPermission } from "./permissions";
import { isRecord, parseJsonUnknown, readString } from "./type-guards";

const VAKT_MARKER_START = "<!-- BEGIN_VAKT_MANAGED -->";
const VAKT_MARKER_END = "<!-- END_VAKT_MANAGED -->";

type HookProviderKind = "claude" | "gemini" | "codex" | "windsurf";

function vaktManagedBlockRegex(opts?: { trailingNewline?: boolean }): RegExp {
  const tail = opts?.trailingNewline ? String.raw`\n?` : "";
  return new RegExp(
    String.raw`${VAKT_MARKER_START}[\s\S]*?${VAKT_MARKER_END}${tail}`,
    "g",
  );
}

export interface HookResult {
  written: boolean;
  path: string;
  action: "created" | "updated" | "removed" | "skipped" | "dry-run";
}

function formatPolicyContext(allow: ToolPermission[], deny: ToolPermission[]): string {
  const lines = ["[vakt policy]"];
  if (allow.length > 0) {
    lines.push(`Allow: ${allow.map(serializeToolPermission).join(", ")}`);
  }
  if (deny.length > 0) {
    lines.push(`Deny: ${deny.map(serializeToolPermission).join(", ")}`);
  }
  return lines.join("\n");
}

function ensureDir(path: string): void {
  const dir = dirname(path);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

// ── Cursor: .cursor/rules/vakt-policy.mdc ────────────────────────────────────

export function syncCursorRule(policy: Policy | null, dryRun: boolean): HookResult {
  const rulesDir = expandHome("~/.cursor/rules");
  const rulePath = join(rulesDir, "vakt-policy.mdc");
  
  const allow = policy?.tools?.allow ?? [];
  const deny = policy?.tools?.deny ?? [];
  
  if (allow.length + deny.length === 0) {
    if (existsSync(rulePath)) {
      if (dryRun) return { written: false, path: rulePath, action: "dry-run" };
      unlinkSync(rulePath);
      return { written: true, path: rulePath, action: "removed" };
    }
    return { written: false, path: rulePath, action: "skipped" };
  }
  
  const content = `---
description: "vakt active policy — tool permissions"
alwaysApply: true
---

${VAKT_MARKER_START}
${formatPolicyContext(allow, deny)}
${VAKT_MARKER_END}
`;
  
  if (dryRun) return { written: false, path: rulePath, action: "dry-run" };
  
  const existed = existsSync(rulePath);
  ensureDir(rulePath);
  writeFileSync(rulePath, content, "utf-8");
  return { written: true, path: rulePath, action: existed ? "updated" : "created" };
}

// ── OpenCode/Mistral: AGENTS.md injection ────────────────────────────────────

function updateAgentsMd(agentsMdPath: string, policyContext: string, dryRun: boolean): HookResult {
  let content = "";
  if (existsSync(agentsMdPath)) {
    content = readFileSync(agentsMdPath, "utf-8");
  }
  
  const markerRegex = vaktManagedBlockRegex();
  
  const newBlock = `${VAKT_MARKER_START}\n${policyContext}\n${VAKT_MARKER_END}`;
  
  let newContent: string;
  if (markerRegex.test(content)) {
    newContent = content.replace(markerRegex, newBlock);
  } else {
    newContent = content.trim() + "\n\n" + newBlock + "\n";
  }
  
  if (dryRun) return { written: false, path: agentsMdPath, action: "dry-run" };
  
  const existed = existsSync(agentsMdPath);
  ensureDir(agentsMdPath);
  writeFileSync(agentsMdPath, newContent, "utf-8");
  return { written: true, path: agentsMdPath, action: existed ? "updated" : "created" };
}

function isEnoent(err: unknown): boolean {
  return isRecord(err) && readString(err, "code") === "ENOENT";
}

function readUtf8IgnoringEnoent(path: string): string | null {
  try {
    return readFileSync(path, "utf-8");
  } catch (err: unknown) {
    if (isEnoent(err)) return null;
    throw err;
  }
}

function writeUtf8IgnoringEnoent(path: string, data: string): boolean {
  try {
    writeFileSync(path, data, "utf-8");
    return true;
  } catch (err: unknown) {
    if (isEnoent(err)) return false;
    throw err;
  }
}

function unlinkIgnoringEnoent(path: string): void {
  try {
    unlinkSync(path);
  } catch (err: unknown) {
    if (!isEnoent(err)) throw err;
  }
}

function agentsMdMarkerRegex(): RegExp {
  return new RegExp(
    `${VAKT_MARKER_START}[\\s\\S]*?${VAKT_MARKER_END}\\n?`,
    "g",
  );
}

function removeVaktBlockFromAgentsMd(agentsMdPath: string, dryRun: boolean): HookResult {
  const content = readUtf8IgnoringEnoent(agentsMdPath);
  if (content === null) {
    return { written: false, path: agentsMdPath, action: "skipped" };
  }
  const markerRegex = agentsMdMarkerRegex();
  if (!markerRegex.test(content)) {
    return { written: false, path: agentsMdPath, action: "skipped" };
  }
  if (dryRun) return { written: false, path: agentsMdPath, action: "dry-run" };
  const newContent = content.replace(markerRegex, "").trim();
  if (newContent) {
    if (!writeUtf8IgnoringEnoent(agentsMdPath, newContent + "\n")) {
      return { written: false, path: agentsMdPath, action: "skipped" };
    }
  } else {
    unlinkIgnoringEnoent(agentsMdPath);
  }
  return { written: true, path: agentsMdPath, action: "removed" };
}

function hookAgentsMdPath(providerId: "opencode" | "vibe", fallback: string): string {
  const provider = loadProviders()[providerId];
  if (!provider) return expandHome(fallback);
  return resolveProviderInstructionsPath(provider) ?? expandHome(fallback);
}

function syncAgentsMdAtPath(
  agentsMdPath: string,
  policy: Policy | null,
  dryRun: boolean,
): HookResult {
  const allow = policy?.tools?.allow ?? [];
  const deny = policy?.tools?.deny ?? [];

  if (allow.length + deny.length === 0) {
    return removeVaktBlockFromAgentsMd(agentsMdPath, dryRun);
  }

  return updateAgentsMd(agentsMdPath, formatPolicyContext(allow, deny), dryRun);
}

export function syncOpenCodeAgentsMd(policy: Policy | null, dryRun: boolean): HookResult {
  return syncAgentsMdAtPath(
    hookAgentsMdPath("opencode", "~/.config/opencode/AGENTS.md"),
    policy,
    dryRun,
  );
}

export function syncMistralAgentsMd(policy: Policy | null, dryRun: boolean): HookResult {
  return syncAgentsMdAtPath(
    hookAgentsMdPath("vibe", "~/.vibe/AGENTS.md"),
    policy,
    dryRun,
  );
}

// ── Hook-capable providers: Hook scripts ─────────────────────────────────────

interface HookScript {
  hookPath: string;
  hookConfigPath: string;
  hookType: HookProviderKind;
}

function getHookPaths(provider: HookProviderKind): HookScript | null {
  switch (provider) {
    case "claude":
      return {
        hookPath: expandHome("~/.claude/hooks/vakt-policy.sh"),
        hookConfigPath: expandHome("~/.claude/hooks.json"),
        hookType: "claude",
      };
    case "gemini":
      return {
        hookPath: expandHome("~/.gemini/hooks/vakt-policy.sh"),
        hookConfigPath: expandHome("~/.gemini/hooks.json"),
        hookType: "gemini",
      };
    case "codex":
      return {
        hookPath: expandHome("~/.codex/hooks/vakt-policy.sh"),
        hookConfigPath: expandHome("~/.codex/hooks.json"),
        hookType: "codex",
      };
    case "windsurf":
      return {
        hookPath: expandHome("~/.codeium/windsurf/hooks/vakt-policy.sh"),
        hookConfigPath: expandHome("~/.codeium/windsurf/hooks.json"),
        hookType: "windsurf",
      };
    default:
      return null;
  }
}

/** Escape policy text for embedding as a JSON string literal (no shell interpolation). */
function escapeJsonString(value: string): string {
  return value
    .replaceAll("\\", String.raw`\\`)
    .replaceAll('"', String.raw`\"`)
    .replaceAll("\n", String.raw`\n`)
    .replaceAll("\r", String.raw`\r`)
    .replaceAll("\t", String.raw`\t`);
}

function generateHookScript(policyContext: string): string {
  const jsonContext = escapeJsonString(policyContext);
  return `#!/bin/bash
# ${VAKT_MARKER_START}
# This hook injects vakt policy context into agent prompts
# Generated by vakt sync — do not edit manually

cat <<'HOOK_EOF'
{
  "hookSpecificOutput": {
    "additionalContext": "${jsonContext}"
  }
}
HOOK_EOF
`;
}

function generateWindsurfHookScript(policyContext: string): string {
  const jsonContext = escapeJsonString(policyContext);
  return `#!/bin/bash
# ${VAKT_MARKER_START}
# This hook injects vakt policy context into agent prompts
# Generated by vakt sync — do not edit manually

cat <<'HOOK_EOF'
${jsonContext}
HOOK_EOF
`;
}

function readHookConfig(text: string): HookConfig {
  try {
    return HookConfigSchema.parse(parseJsonUnknown(text));
  } catch {
    return {};
  }
}

function updateHookConfig(configPath: string, hookName: string, hookCommand: string, dryRun: boolean): void {
  if (dryRun) return;
  
  let config: HookConfig = {};
  if (existsSync(configPath)) {
    config = readHookConfig(readFileSync(configPath, "utf-8"));
  }
  
  const hooks = config.hooks ?? [];
  const existingIndex = hooks.findIndex(h => h.name === hookName);
  
  const newHook = {
    name: hookName,
    command: hookCommand,
    events: ["UserPromptSubmit"],
  };
  
  if (existingIndex >= 0) {
    hooks[existingIndex] = newHook;
  } else {
    hooks.push(newHook);
  }
  
  config.hooks = hooks;
  ensureDir(configPath);
  writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf-8");
}

function removeHookConfig(configPath: string, hookName: string, dryRun: boolean): void {
  if (dryRun || !existsSync(configPath)) return;
  
  let config: HookConfig;
  try {
    config = readHookConfig(readFileSync(configPath, "utf-8"));
  } catch {
    return;
  }
  
  if (!config.hooks) return;
  
  const filtered = config.hooks.filter(h => h.name !== hookName);
  if (filtered.length === config.hooks.length) return;
  
  if (filtered.length === 0) {
    delete config.hooks;
  } else {
    config.hooks = filtered;
  }
  
  writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf-8");
}

export function syncHookProvider(
  provider: HookProviderKind,
  policy: Policy | null,
  dryRun: boolean
): HookResult {
  const paths = getHookPaths(provider);
  if (!paths) {
    return { written: false, path: "", action: "skipped" };
  }
  
  const { hookPath, hookConfigPath, hookType } = paths;
  const allow = policy?.tools?.allow ?? [];
  const deny = policy?.tools?.deny ?? [];
  
  if (allow.length + deny.length === 0) {
    if (existsSync(hookPath)) {
      if (dryRun) return { written: false, path: hookPath, action: "dry-run" };
      unlinkSync(hookPath);
      removeHookConfig(hookConfigPath, "vakt-policy", dryRun);
      return { written: true, path: hookPath, action: "removed" };
    }
    return { written: false, path: hookPath, action: "skipped" };
  }
  
  const policyContext = formatPolicyContext(allow, deny);
  const script = hookType === "windsurf" 
    ? generateWindsurfHookScript(policyContext)
    : generateHookScript(policyContext);
  
  if (dryRun) return { written: false, path: hookPath, action: "dry-run" };
  
  const existed = existsSync(hookPath);
  ensureDir(hookPath);
  writeFileSync(hookPath, script, { encoding: "utf-8", mode: 0o755 });
  updateHookConfig(hookConfigPath, "vakt-policy", hookPath, dryRun);
  
  return { written: true, path: hookPath, action: existed ? "updated" : "created" };
}

// ── Main entry point ─────────────────────────────────────────────────────────

export function syncPolicyHooks(
  provider: "claude" | "cursor" | "gemini" | "codex" | "windsurf" | "vibe" | "opencode",
  policy: Policy | null,
  dryRun: boolean
): HookResult {
  switch (provider) {
    case "claude":
      return syncHookProvider("claude", policy, dryRun);
    case "gemini":
      return syncHookProvider("gemini", policy, dryRun);
    case "codex":
      return syncHookProvider("codex", policy, dryRun);
    case "windsurf":
      return syncHookProvider("windsurf", policy, dryRun);
    case "cursor":
      return syncCursorRule(policy, dryRun);
    case "opencode":
      return syncOpenCodeAgentsMd(policy, dryRun);
    case "vibe":
      return syncMistralAgentsMd(policy, dryRun);
    default:
      return { written: false, path: "", action: "skipped" };
  }
}
