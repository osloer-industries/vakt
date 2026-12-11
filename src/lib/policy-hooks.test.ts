import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "fs";
import { join } from "path";
import { quoteHookScriptCommand, syncPolicyHooks } from "./policy-hooks";
import { loadProviders } from "./config";
import { expectDefined } from "./test-assert";
import { isRecord, parseJsonUnknown } from "./type-guards";
import type { Policy, ToolPermission } from "./schemas";

const TEST_HOME = join(process.cwd(), ".test-home-policy-hooks");

const policyWithTools: Policy = {
  version: "1",
  default: "deny",
  registryPolicy: "warn-unverified",
  tools: {
    allow: [{ tool: "Read" }] satisfies ToolPermission[],
    deny: [{ tool: "WebSearch" }] satisfies ToolPermission[],
  },
};

const emptyToolsPolicy: Policy = {
  version: "1",
  default: "allow",
  registryPolicy: "allow-unverified",
  tools: { allow: [], deny: [] },
};

function readSettingsJson(path: string): Record<string, unknown> {
  const raw = parseJsonUnknown(readFileSync(path, "utf-8"));
  if (!isRecord(raw)) throw new Error("settings not an object");
  return raw;
}

describe("syncPolicyHooks (Claude nested settings)", () => {
  const claude = loadProviders().claude;
  if (!claude) throw new Error("missing claude provider");

  beforeEach(() => {
    if (existsSync(TEST_HOME)) rmSync(TEST_HOME, { recursive: true });
    mkdirSync(TEST_HOME, { recursive: true });
    process.env.HOME = TEST_HOME;
    process.env.USERPROFILE = TEST_HOME;
  });

  afterEach(() => {
    if (existsSync(TEST_HOME)) rmSync(TEST_HOME, { recursive: true });
  });

  it("writes UserPromptSubmit command hook into settings.json", () => {
    syncPolicyHooks(claude, policyWithTools, false);
    const settings = readSettingsJson(join(TEST_HOME, ".claude", "settings.json"));
    const hooksRoot = expectDefined(settings.hooks, "hooks");
    if (!isRecord(hooksRoot)) throw new Error("hooks not object");
    const groupsUnknown = hooksRoot.UserPromptSubmit;
    if (!Array.isArray(groupsUnknown) || groupsUnknown.length === 0) {
      throw new Error("missing UserPromptSubmit groups");
    }
    let group: Record<string, unknown> | undefined;
    for (const entry of groupsUnknown) {
      if (isRecord(entry)) {
        group = entry;
        break;
      }
    }
    if (!group) throw new Error("bad group");
    const handlersUnknown = group.hooks;
    if (!Array.isArray(handlersUnknown) || handlersUnknown.length === 0) {
      throw new Error("missing handlers");
    }
    let handler: Record<string, unknown> | undefined;
    for (const entry of handlersUnknown) {
      if (isRecord(entry)) {
        handler = entry;
        break;
      }
    }
    if (!handler) throw new Error("bad handler");
    expect(handler.type).toBe("command");
    expect(String(handler.command)).toContain("vakt-policy.sh");
  });

  it("escapes backslashes and quotes in hook JSON output", () => {
    const trailSpecifier = 'echo "trail\\"';
    const policyWithEscapes: Policy = {
      ...policyWithTools,
      tools: {
        allow: [{ tool: "Bash", specifier: trailSpecifier }] satisfies ToolPermission[],
        deny: [],
      },
    };
    syncPolicyHooks(claude, policyWithEscapes, false);
    const hookPath = join(TEST_HOME, ".claude", "hooks", "vakt-policy.sh");
    const content = readFileSync(hookPath, "utf-8");
    expect(content).toContain('echo \\"trail\\\\\\"');
  });

  it("quotes hook paths that contain spaces in settings.json command", () => {
    expect(quoteHookScriptCommand("/Users/Jane Doe/.claude/hooks/vakt-policy.sh")).toBe(
      '"/Users/Jane Doe/.claude/hooks/vakt-policy.sh"',
    );
  });

  it("replaces malformed hooks in existing settings without throwing", () => {
    const dir = join(TEST_HOME, ".claude");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "settings.json"),
      JSON.stringify({ hooks: { UserPromptSubmit: [{}] } }) + "\n",
    );
    expect(() => syncPolicyHooks(claude, policyWithTools, false)).not.toThrow();
    const settings = readSettingsJson(join(dir, "settings.json"));
    expect(JSON.stringify(settings)).toContain("vakt-policy.sh");
  });

  it("merges with existing permissions and removes vakt hook when policy clears", () => {
    const dir = join(TEST_HOME, ".claude");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "settings.json"), JSON.stringify({ permissions: { deny: ["Bash"] } }) + "\n");
    syncPolicyHooks(claude, policyWithTools, false);
    syncPolicyHooks(claude, emptyToolsPolicy, false);
    const settings = readSettingsJson(join(dir, "settings.json"));
    const perms = expectDefined(settings.permissions, "permissions");
    if (!isRecord(perms)) throw new Error("permissions not object");
    expect(perms.deny).toEqual(["Bash"]);
    const hooksRoot = settings.hooks;
    const emptyHooks =
      hooksRoot === undefined
      || (isRecord(hooksRoot)
        && (hooksRoot.UserPromptSubmit === undefined
          || (Array.isArray(hooksRoot.UserPromptSubmit) && hooksRoot.UserPromptSubmit.length === 0)));
    expect(emptyHooks).toBe(true);
    expect(existsSync(join(dir, "hooks", "vakt-policy.sh"))).toBe(false);
  });
});