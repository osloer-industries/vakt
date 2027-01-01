#!/usr/bin/env bun
/**
 * Fail when package.json uses semver range specifiers or when CI/install scripts
 * run `bun install` without `--frozen-lockfile`.
 *
 * Usage: bun run scripts/check-exact-deps.ts
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const DEP_FIELDS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const;

const PackageJsonDepsSchema = z.object({
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
  optionalDependencies: z.record(z.string(), z.string()).optional(),
  peerDependencies: z.record(z.string(), z.string()).optional(),
});

const FROZEN_INSTALL_SCAN_ROOTS = [".github/workflows", "tests/docker"] as const;

function isProtocolPinned(trimmed: string): boolean {
  return (
    trimmed.startsWith("workspace:") ||
    trimmed.startsWith("github:") ||
    trimmed.startsWith("git+") ||
    trimmed.startsWith("file:")
  );
}

function semverSpecFromVersion(trimmed: string): string {
  const npmAlias = /^npm:[^@]+@(.+)$/.exec(trimmed);
  return npmAlias?.[1] ?? trimmed;
}

function isLooseSemverRange(spec: string): boolean {
  if (/^[\d.]+\+[\w.-]+$/.test(spec)) {
    return false;
  }
  const rangePrefix = spec.startsWith("^") || spec.startsWith("~") || spec.startsWith("*");
  if (rangePrefix) {
    return true;
  }
  if (/^[<>=]/.test(spec)) {
    return true;
  }
  const hasRangeToken =
    spec.includes(" || ") || spec.includes(" - ") || spec.includes("x") || spec.includes("X");
  if (hasRangeToken) {
    return true;
  }
  return spec === "latest";
}

/** True when the version string is not an exact pin (allows github:, npm:, and plain x.y.z). */
export function isRangeSpecifier(version: string): boolean {
  const trimmed = version.trim();
  if (trimmed.length === 0) {
    return true;
  }
  if (isProtocolPinned(trimmed)) {
    return false;
  }
  return isLooseSemverRange(semverSpecFromVersion(trimmed));
}

function findPackageJsonFiles(dir: string, acc: string[]): void {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const dirent of entries) {
    if (dirent.name === "node_modules" || dirent.name === ".git") {
      continue;
    }
    const full = join(dir, dirent.name);
    if (dirent.isDirectory()) {
      findPackageJsonFiles(full, acc);
      continue;
    }
    if (dirent.isFile() && dirent.name === "package.json") {
      acc.push(full);
    }
  }
}

/** Collect package.json paths under repo root (including root package.json). */
export function collectPackageJsonPaths(repoRoot: string): string[] {
  const paths = [join(repoRoot, "package.json")];
  findPackageJsonFiles(join(repoRoot, "packages"), paths);
  findPackageJsonFiles(join(repoRoot, "tests"), paths);
  return [...new Set(paths)];
}

/** Validate dependency version fields in one package.json document. */
export function checkPackageJsonDepVersions(relPath: string, content: string): string[] {
  const messages: string[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    messages.push(`${relPath}: invalid JSON`);
    return messages;
  }
  const parsed = PackageJsonDepsSchema.safeParse(raw);
  if (!parsed.success) {
    messages.push(
      `${relPath}: invalid package.json shape (${parsed.error.issues[0]?.message ?? "parse error"})`,
    );
    return messages;
  }
  const pkg = parsed.data;
  for (const field of DEP_FIELDS) {
    const deps = pkg[field];
    if (!deps) {
      continue;
    }
    for (const [name, version] of Object.entries(deps)) {
      if (isRangeSpecifier(version)) {
        messages.push(`${relPath}: ${field}.${name} uses range specifier "${version}"`);
      }
    }
  }
  return messages;
}

/** Flag `bun install` lines that omit `--frozen-lockfile` in one file's text. */
export function checkFrozenBunInstallLines(relPath: string, content: string): string[] {
  const messages: string[] = [];
  for (const line of content.split("\n")) {
    if (!line.includes("bun install")) {
      continue;
    }
    if (line.includes("--frozen-lockfile")) {
      continue;
    }
    messages.push(`${relPath}: bun install must use --frozen-lockfile (${line.trim()})`);
  }
  return messages;
}

function listRegularFilesInDir(dir: string): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const dirent of entries) {
    if (dirent.isFile()) {
      files.push(join(dir, dirent.name));
    }
  }
  return files;
}

/** Run all exact-deps checks; returns human-readable issue messages. */
export function runExactDepsCheck(repoRoot: string): string[] {
  const messages: string[] = [];
  const seen = new Set<string>();

  for (const file of collectPackageJsonPaths(repoRoot)) {
    if (seen.has(file)) {
      continue;
    }
    seen.add(file);
    const rel = relative(repoRoot, file);
    let content: string;
    try {
      content = readFileSync(file, "utf8");
    } catch {
      messages.push(`${rel}: could not read package.json`);
      continue;
    }
    messages.push(...checkPackageJsonDepVersions(rel, content));
    if (file === join(repoRoot, "package.json")) {
      messages.push(...checkFrozenBunInstallLines(rel, content));
    }
  }

  for (const scanRoot of FROZEN_INSTALL_SCAN_ROOTS) {
    const absoluteRoot = join(repoRoot, scanRoot);
    for (const file of listRegularFilesInDir(absoluteRoot)) {
      const rel = relative(repoRoot, file);
      let content: string;
      try {
        content = readFileSync(file, "utf8");
      } catch {
        messages.push(`${rel}: could not read file for frozen-lockfile scan`);
        continue;
      }
      messages.push(...checkFrozenBunInstallLines(rel, content));
    }
  }

  return messages;
}

function main(): void {
  const messages = runExactDepsCheck(REPO_ROOT);
  if (messages.length > 0) {
    for (const msg of messages) {
      process.stderr.write(`  ✗  ${msg}\n`);
    }
    process.stderr.write(`check-exact-deps: ${messages.length} problem(s)\n`);
    process.exit(1);
  }
  process.stdout.write(
    "✓ package.json files use exact dependency versions; install paths use frozen lockfile\n",
  );
}

if (import.meta.main) {
  main();
}