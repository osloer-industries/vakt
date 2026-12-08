import type { Command } from "commander";
import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { AGENTS_DIR, expandHome, loadAgentConfig } from "../lib/config";
import { resolveCommandOnPath } from "../lib/safe-exec";
import type { DoctorCommandOptions } from "../lib/schemas";

const MIN_CLAUDE = { major: 2, minor: 1, patch: 281 };

const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
function suppressorPath(dir: string, name: string): string | null {
  const atRoot = join(dir, name);
  if (existsSync(atRoot)) return atRoot;
  const inClaude = join(dir, ".claude", name);
  return existsSync(inClaude) ? inClaude : null;
}

function firstSuppressorOnPath(dir: string): string | null {
  for (const name of ["CLAUDE.md", "CLAUDE.local.md"] as const) {
    const hit = suppressorPath(dir, name);
    if (hit) return hit;
  }
  return null;
}

function findSuppressorWarnings(projectRoot: string): string[] {
  const root = resolve(projectRoot);
  if (!existsSync(join(root, "AGENTS.md"))) return [];

  let dir = root;
  while (true) {
    const hit = firstSuppressorOnPath(dir);
    if (hit) {
      return [
        `${basename(hit)} at or above ${root} can disable native AGENTS.md in Claude Code — ` +
          `remove it or set Project instructions to claude-md-and-agents-md in /config (${hit})`,
      ];
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return [];
}

function claudeVersionWarnings(): string[] {
  const bin = resolveCommandOnPath("claude");
  if (!bin) {
    return ["Could not verify Claude Code version (claude not found on PATH)"];
  }
  const result = spawnSync(bin, ["--version"], { encoding: "utf-8" });
  if (result.status !== 0) {
    return ["Could not verify Claude Code version (claude --version failed)"];
  }
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(result.stdout ?? result.stderr ?? "");
  if (!match?.[1] || !match[2] || !match[3]) {
    return ["Could not verify Claude Code version (unrecognized claude --version output)"];
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (major < MIN_CLAUDE.major
    || (major === MIN_CLAUDE.major && minor < MIN_CLAUDE.minor)
    || (major === MIN_CLAUDE.major && minor === MIN_CLAUDE.minor && patch < MIN_CLAUDE.patch)) {
    return [
      `Claude Code ${major}.${minor}.${patch} may not read AGENTS.md natively (need ≥ ${MIN_CLAUDE.major}.${MIN_CLAUDE.minor}.${MIN_CLAUDE.patch})`,
    ];
  }
  return [];
}

function projectRoots(paths: Record<string, string>, extra: string[]): string[] {
  const roots = new Set(extra.map((p) => resolve(expandHome(p))));
  const code = paths.code;
  if (!code) return [...roots];
  const codeRoot = resolve(expandHome(code));
  try {
    if (!statSync(codeRoot).isDirectory()) return [...roots];
    roots.add(codeRoot);
    for (const entry of readdirSync(codeRoot)) {
      const full = join(codeRoot, entry);
      try {
        if (statSync(full).isDirectory()) roots.add(full);
      } catch {
        // skip
      }
    }
  } catch {
    // skip
  }
  return [...roots];
}

export function registerDoctor(program: Command): void {
  program
    .command("doctor")
    .description("Warn when Claude Code setup silences AGENTS.md")
    .argument("[project...]", "Extra project roots to scan")
    .option("--strict", "Exit 1 when any warning is reported")
    .action((projects: string[], opts: DoctorCommandOptions) => {
      if (!existsSync(join(AGENTS_DIR, "config.json"))) {
        console.error("Run 'vakt init' first");
        process.exit(1);
      }

      const config = loadAgentConfig();
      const warnings: string[] = [];
      for (const root of projectRoots(config.paths, projects)) {
        warnings.push(...findSuppressorWarnings(root));
      }
      warnings.push(...claudeVersionWarnings());

      console.log();
      console.log("vakt doctor");
      console.log();

      if (warnings.length === 0) {
        console.log(`  ${green("✓")}  No AGENTS.md issues found`);
        console.log();
        return;
      }

      for (const w of warnings) console.log(`  ${yellow("⚠")}  ${w}`);
      console.log();
      if (opts.strict) process.exit(1);
    });
}