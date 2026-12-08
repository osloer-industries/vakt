import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { expandHome } from "./config";
import { requireExecutable } from "./safe-exec";

const CLAUDE_AGENTS_MD_MIN_VERSION = { major: 2, minor: 1, patch: 281 };

const SUPPRESSOR_FILENAMES = new Set([
  "CLAUDE.md",
  "CLAUDE.local.md",
]);

export interface InstructionCheckFinding {
  kind: "suppressor" | "claude-version";
  message: string;
  path?: string;
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function hasAgentsMd(projectRoot: string): boolean {
  return existsSync(join(projectRoot, "AGENTS.md"));
}

function claudeSuppressorAt(projectRoot: string): string | null {
  for (const name of SUPPRESSOR_FILENAMES) {
    const atRoot = join(projectRoot, name);
    if (existsSync(atRoot)) return atRoot;
    const inDotClaude = join(projectRoot, ".claude", name);
    if (existsSync(inDotClaude)) return inDotClaude;
  }
  return null;
}

export function findAgentsMdSuppressors(projectRoot: string): InstructionCheckFinding[] {
  const root = resolve(projectRoot);
  if (!hasAgentsMd(root)) return [];

  const findings: InstructionCheckFinding[] = [];
  let dir = root;
  while (true) {
    const hit = claudeSuppressorAt(dir);
    if (hit) {
      findings.push({
        kind: "suppressor",
        path: hit,
        message:
          `${basename(hit)} at or above ${root} disables native AGENTS.md in Claude Code — ` +
          `remove it or set Project instructions to claude-md-and-agents-md in /config`,
      });
      break;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return findings;
}

function parseClaudeVersion(raw: string): { major: number; minor: number; patch: number } | null {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(raw);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if ([major, minor, patch].some((n) => Number.isNaN(n))) return null;
  return { major, minor, patch };
}

function versionLessThan(
  a: { major: number; minor: number; patch: number },
  b: { major: number; minor: number; patch: number },
): boolean {
  if (a.major !== b.major) return a.major < b.major;
  if (a.minor !== b.minor) return a.minor < b.minor;
  return a.patch < b.patch;
}

export function checkClaudeCodeVersion(): InstructionCheckFinding | null {
  let claudeBin: string;
  try {
    claudeBin = requireExecutable("claude");
  } catch {
    return null;
  }
  const result = spawnSync(claudeBin, ["--version"], { encoding: "utf-8" });
  if (result.status !== 0) return null;
  const parsed = parseClaudeVersion(result.stdout ?? result.stderr ?? "");
  if (!parsed) return null;
  if (versionLessThan(parsed, CLAUDE_AGENTS_MD_MIN_VERSION)) {
    return {
      kind: "claude-version",
      message:
        `Claude Code ${parsed.major}.${parsed.minor}.${parsed.patch} is older than ` +
        `${CLAUDE_AGENTS_MD_MIN_VERSION.major}.${CLAUDE_AGENTS_MD_MIN_VERSION.minor}.` +
        `${CLAUDE_AGENTS_MD_MIN_VERSION.patch}, which may not read AGENTS.md natively`,
    };
  }
  return null;
}

function addImmediateChildProjectDirs(roots: Set<string>, codeRoot: string): void {
  let entries: string[];
  try {
    entries = readdirSync(codeRoot);
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = join(codeRoot, entry);
    if (isDirectory(full)) roots.add(full);
  }
}

export function discoverProjectRoots(paths: Record<string, string>, extra: string[]): string[] {
  const roots = new Set<string>();
  for (const p of extra) {
    roots.add(resolve(expandHome(p)));
  }
  const code = paths.code;
  if (!code) return [...roots];

  const codeRoot = resolve(expandHome(code));
  if (!isDirectory(codeRoot)) return [...roots];

  roots.add(codeRoot);
  addImmediateChildProjectDirs(roots, codeRoot);
  return [...roots];
}

export function runInstructionChecks(
  paths: Record<string, string>,
  projectRoots: string[],
): InstructionCheckFinding[] {
  const findings: InstructionCheckFinding[] = [];
  for (const root of discoverProjectRoots(paths, projectRoots)) {
    findings.push(...findAgentsMdSuppressors(root));
  }
  const versionFinding = checkClaudeCodeVersion();
  if (versionFinding) findings.push(versionFinding);
  return findings;
}