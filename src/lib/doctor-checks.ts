import { existsSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { resolveCommandOnPath } from "./safe-exec";

const MIN_CLAUDE = { major: 2, minor: 1, patch: 281 };
const SUPPRESSORS = ["CLAUDE.md", "CLAUDE.local.md"] as const;
const VERSION_RE = /\d+\.\d+\.\d+/;

function suppressorHit(dir: string): string | null {
  for (const name of SUPPRESSORS) {
    const rootHit = join(dir, name);
    if (existsSync(rootHit)) return rootHit;
    const nestedHit = join(dir, ".claude", name);
    if (existsSync(nestedHit)) return nestedHit;
  }
  return null;
}

export function suppressorWarning(projectRoot: string): string | null {
  const root = resolve(projectRoot);
  if (!existsSync(join(root, "AGENTS.md"))) return null;
  let dir = root;
  while (true) {
    const hit = suppressorHit(dir);
    if (hit) {
      return (
        `${basename(hit)} above ${root} can silence AGENTS.md in Claude Code — ` +
        `remove it or use claude-md-and-agents-md in /config (${hit})`
      );
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function parseSemver(text: string): { major: number; minor: number; patch: number } | null {
  const match = VERSION_RE.exec(text.trim());
  if (!match) return null;
  const parts = match[0].split(".");
  const major = Number(parts[0]);
  const minor = Number(parts[1]);
  const patch = Number(parts[2]);
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) return null;
  return { major, minor, patch };
}

function tooOld(major: number, minor: number, patch: number): boolean {
  return major < MIN_CLAUDE.major
    || (major === MIN_CLAUDE.major && minor < MIN_CLAUDE.minor)
    || (major === MIN_CLAUDE.major && minor === MIN_CLAUDE.minor && patch < MIN_CLAUDE.patch);
}

export function oldClaudeWarning(): string | null {
  const bin = resolveCommandOnPath("claude");
  if (!bin) return null;
  const result = spawnSync(bin, ["--version"], { encoding: "utf-8" });
  if (result.status !== 0) return null;
  const parsed = parseSemver(result.stdout ?? result.stderr ?? "");
  if (!parsed || !tooOld(parsed.major, parsed.minor, parsed.patch)) return null;
  return (
    `Claude Code ${parsed.major}.${parsed.minor}.${parsed.patch} may not read AGENTS.md natively ` +
    `(need ≥ ${MIN_CLAUDE.major}.${MIN_CLAUDE.minor}.${MIN_CLAUDE.patch})`
  );
}

export function collectDoctorWarnings(projectRoots: string[]): string[] {
  const warnings: string[] = [];
  for (const root of projectRoots) {
    const msg = suppressorWarning(root);
    if (msg) warnings.push(msg);
  }
  const version = oldClaudeWarning();
  if (version) warnings.push(version);
  return warnings;
}