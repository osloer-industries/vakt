import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "fs";
import { join } from "path";
import {
  mergeClaudeUserPromptSubmitHook,
  readClaudeSettingsDocument,
  removeClaudePolicyHooks,
  syncClaudePolicyHooks,
  syncPolicyHooks,
  VAKT_POLICY_HOOK_SCRIPT,
} from "./policy-hooks";
import { loadProviders } from "./config";
import type { Policy, ToolPermission } from "./schemas";

const TEST_HOME = join(process.cwd(), ".test-home-policy-hooks");

const mockPolicy: Policy = {
  version: "1",
  default: "deny",
  registryPolicy: "warn-unverified",
  tools: {
    allow: [{ tool: "Read" }, { tool: "Edit" }] satisfies ToolPermission[],
    deny: [{ tool: "WebSearch" }] satisfies ToolPermission[],
  },
};

const emptyPolicy: Policy = {
  version: "1",
  default: "allow",
  registryPolicy: "allow-unverified",
  tools: { allow: [], deny: [] },
};

describe("policy-hooks", () => {
  beforeEach(() => {
    if (existsSync(TEST_HOME)) rmSync(TEST_HOME, { recursive: true });
    mkdirSync(TEST_HOME, { recursive: true });
    process.env.HOME = TEST_HOME;
    process.env.USERPROFILE = TEST_HOME;
  });

  afterEach(() => {
    if (existsSync(TEST_HOME)) rmSync(TEST_HOME, { recursive: true });
  });

  describe("mergeClaudeUserPromptSubmitHook", () => {
    it("writes nested Claude hook schema with type command", () => {
      const merged = mergeClaudeUserPromptSubmitHook(
        { permissions: { allow: ["Read"] } },
        "/home/user/.claude/hooks/vakt-policy.sh",
        "UserPromptSubmit",
      );
      const groups = merged.hooks?.UserPromptSubmit;
      expect(groups?.length).toBe(1);
      const handler = groups?.[0]?.hooks[0];
      expect(handler?.type).toBe("command");
      expect(handler?.command).toContain(VAKT_POLICY_HOOK_SCRIPT);
      expect(merged.permissions).toEqual({ allow: ["Read"] });
    });

    it("preserves pre-existing user hook handlers", () => {
      const base = readClaudeSettingsDocument(
        JSON.stringify({
          hooks: {
            UserPromptSubmit: [
              {
                hooks: [{ type: "command", command: "/usr/local/bin/my-hook.sh" }],
              },
            ],
          },
        }),
      );
      const merged = mergeClaudeUserPromptSubmitHook(
        base,
        "/home/user/.claude/hooks/vakt-policy.sh",
        "UserPromptSubmit",
      );
      const handlers = merged.hooks?.UserPromptSubmit?.[0]?.hooks ?? [];
      expect(handlers.some((h) => h.command.includes("my-hook"))).toBe(true);
      expect(handlers.some((h) => h.command.includes(VAKT_POLICY_HOOK_SCRIPT))).toBe(true);
    });

    it("removes only vakt-owned handlers on cleanup", () => {
      const base = mergeClaudeUserPromptSubmitHook(
        {},
        "/home/user/.claude/hooks/vakt-policy.sh",
        "UserPromptSubmit",
      );
      base.hooks = {
        UserPromptSubmit: [
          {
            hooks: [
              { type: "command", command: "/home/user/.claude/hooks/vakt-policy.sh" },
              { type: "command", command: "/opt/custom.sh" },
            ],
          },
        ],
      };
      const cleaned = removeClaudePolicyHooks(base, "UserPromptSubmit");
      const handlers = cleaned.hooks?.UserPromptSubmit?.[0]?.hooks ?? [];
      expect(handlers).toHaveLength(1);
      expect(handlers[0]?.command).toBe("/opt/custom.sh");
    });
  });

  describe("syncClaudePolicyHooks", () => {
    const claude = loadProviders().claude;
    if (!claude) throw new Error("claude provider missing");

    it("creates settings.json hooks and script when policy has tools", () => {
      const result = syncClaudePolicyHooks(claude, mockPolicy, false);
      expect(result.written).toBe(true);
      const settingsPath = join(TEST_HOME, ".claude", "settings.json");
      const scriptPath = join(TEST_HOME, ".claude", "hooks", VAKT_POLICY_HOOK_SCRIPT);
      expect(existsSync(settingsPath)).toBe(true);
      expect(existsSync(scriptPath)).toBe(true);

      const settings = readClaudeSettingsDocument(readFileSync(settingsPath, "utf-8"));
      expect(settings.hooks?.UserPromptSubmit?.[0]?.hooks[0]?.command).toBe(scriptPath);

      const script = readFileSync(scriptPath, "utf-8");
      expect(script).toContain("[vakt policy]");
      expect(script).toContain("WebSearch");
    });

    it("merges with pre-existing user settings.json", () => {
      const claudeDir = join(TEST_HOME, ".claude");
      mkdirSync(claudeDir, { recursive: true });
      writeFileSync(
        join(claudeDir, "settings.json"),
        JSON.stringify({ permissions: { deny: ["Bash"] } }, null, 2) + "\n",
      );

      syncClaudePolicyHooks(claude, mockPolicy, false);
      const settings = readClaudeSettingsDocument(
        readFileSync(join(claudeDir, "settings.json"), "utf-8"),
      );
      expect(settings.permissions?.deny).toEqual(["Bash"]);
      expect(settings.hooks?.UserPromptSubmit).toBeDefined();
    });

    it("removes vakt hook artifacts when policy has no tools", () => {
      syncClaudePolicyHooks(claude, mockPolicy, false);
      syncClaudePolicyHooks(claude, emptyPolicy, false);

      const scriptPath = join(TEST_HOME, ".claude", "hooks", VAKT_POLICY_HOOK_SCRIPT);
      expect(existsSync(scriptPath)).toBe(false);
      const settings = readClaudeSettingsDocument(
        readFileSync(join(TEST_HOME, ".claude", "settings.json"), "utf-8"),
      );
      expect(settings.hooks?.UserPromptSubmit).toBeUndefined();
    });

    it("removes legacy flat ~/.claude/hooks.json entry", () => {
      const claudeDir = join(TEST_HOME, ".claude");
      mkdirSync(claudeDir, { recursive: true });
      writeFileSync(
        join(claudeDir, "hooks.json"),
        JSON.stringify({
          hooks: [{ name: "vakt-policy", command: "echo", events: ["UserPromptSubmit"] }],
        }) + "\n",
      );

      syncClaudePolicyHooks(claude, mockPolicy, false);
      expect(existsSync(join(claudeDir, "hooks.json"))).toBe(false);
    });
  });

  describe("syncPolicyHooks", () => {
    it("skips providers without hook metadata", () => {
      const cursor = loadProviders().cursor;
      if (!cursor) throw new Error("cursor provider missing");
      const result = syncPolicyHooks(cursor, mockPolicy, false);
      expect(result.action).toBe("skipped");
    });
  });
});