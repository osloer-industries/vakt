#!/usr/bin/env bun
/**
 * Fail when package.json uses semver range specifiers or when CI/install scripts
 * run `bun install` without `--frozen-lockfile`.
 *
 * Usage: bun run scripts/check-exact-deps.ts
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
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
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    if (name === "node_modules" || name === ".git") {
      continue;
    }
    const full = join(dir, name);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      findPackageJsonFiles(full, acc);
      continue;
    }
    if (name === "package.json") {
      acc.push(full);
    }
  }
}

let errors = 0;

function fail(msg: string): void {
  process.stderr.write(`  ✗  ${msg}\n`);
  errors += 1;
}

const packageFiles = [join(REPO_ROOT, "package.json")];
findPackageJsonFiles(join(REPO_ROOT, "packages"), packageFiles);
findPackageJsonFiles(join(REPO_ROOT, "tests"), packageFiles);

const seen = new Set<string>();
for (const file of packageFiles) {
  if (seen.has(file)) {
    continue;
  }
  seen.add(file);
  const rel = relative(REPO_ROOT, file);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    fail(`${rel}: invalid JSON`);
    continue;
  }
  const parsed = PackageJsonDepsSchema.safeParse(raw);
  if (!parsed.success) {
    fail(`${rel}: invalid package.json shape (${parsed.error.issues[0]?.message ?? "parse error"})`);
    continue;
  }
  const pkg = parsed.data;
  for (const field of DEP_FIELDS) {
    const deps = pkg[field];
    if (!deps) {
      continue;
    }
    for (const [name, version] of Object.entries(deps)) {
      if (isRangeSpecifier(version)) {
        fail(`${rel}: ${field}.${name} uses range specifier "${version}"`);
      }
    }
  }
}

const frozenInstallScanRoots = [
  join(REPO_ROOT, ".github", "workflows"),
  join(REPO_ROOT, "tests", "docker"),
];
const packageJsonPath = join(REPO_ROOT, "package.json");
const packageJsonText = readFileSync(packageJsonPath, "utf8");

function scanFileForUnfrozenBunInstall(filePath: string, content: string): void {
  const rel = relative(REPO_ROOT, filePath);
  for (const line of content.split("\n")) {
    if (!line.includes("bun install")) {
      continue;
    }
    if (line.includes("--frozen-lockfile")) {
      continue;
    }
    fail(`${rel}: bun install must use --frozen-lockfile (${line.trim()})`);
  }
}

for (const root of frozenInstallScanRoots) {
  let entries: string[];
  try {
    entries = readdirSync(root);
  } catch {
    continue;
  }
  for (const name of entries) {
    const full = join(root, name);
    if (!statSync(full).isFile()) {
      continue;
    }
    scanFileForUnfrozenBunInstall(full, readFileSync(full, "utf8"));
  }
}

scanFileForUnfrozenBunInstall(packageJsonPath, packageJsonText);

if (errors > 0) {
  process.stderr.write(`check-exact-deps: ${errors} problem(s)\n`);
  process.exit(1);
}

process.stdout.write("✓ package.json files use exact dependency versions; install paths use frozen lockfile\n");