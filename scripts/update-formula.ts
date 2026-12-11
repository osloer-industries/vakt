#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const FORMULA_RELATIVE = join("Formula", "vakt.rb");
const RELEASE_BASE = "https://github.com/tn819/vakt/releases/download";

const DARWIN_ARM_BLOCK =
  /(on_arm do\s+url ")[^"]*(".*?sha256 ")[^"]*(")/s;
const LINUX_INTEL_BLOCK =
  /(on_intel do\s+url ")[^"]*(".*?sha256 ")[^"]*(")/s;

export type FormulaUpdateInput = {
  readonly version: string;
  readonly shaDarwinArm64: string;
  readonly shaLinuxX8664: string;
};

export function darwinArmReleaseUrl(version: string): string {
  return `${RELEASE_BASE}/v${version}/vakt-${version}-darwin-arm64.tar.gz`;
}

export function linuxX8664ReleaseUrl(version: string): string {
  return `${RELEASE_BASE}/v${version}/vakt-${version}-linux-x86_64.tar.gz`;
}

export function updateFormulaContent(content: string, input: FormulaUpdateInput): string {
  const { version, shaDarwinArm64, shaLinuxX8664 } = input;
  let updated = content.replace(/version "[^"]*"/, `version "${version}"`);
  updated = updated.replace(DARWIN_ARM_BLOCK, (_match, prefix: string, middle: string, suffix: string) =>
    `${prefix}${darwinArmReleaseUrl(version)}${middle}${shaDarwinArm64}${suffix}`,
  );
  updated = updated.replace(LINUX_INTEL_BLOCK, (_match, prefix: string, middle: string, suffix: string) =>
    `${prefix}${linuxX8664ReleaseUrl(version)}${middle}${shaLinuxX8664}${suffix}`,
  );
  return updated;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.length === 0) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function runUpdateFormulaCli(repoRoot: string): void {
  const version = requireEnv("VERSION");
  const shaDarwinArm64 = requireEnv("SHA_DARWIN_ARM64");
  const shaLinuxX8664 = requireEnv("SHA_LINUX_X86_64");
  const formulaPath = join(repoRoot, FORMULA_RELATIVE);
  const content = readFileSync(formulaPath, "utf8");
  const updated = updateFormulaContent(content, {
    version,
    shaDarwinArm64,
    shaLinuxX8664,
  });
  writeFileSync(formulaPath, updated, "utf8");
  process.stdout.write(`Updated formula to v${version}\n`);
}

function isDirectExecution(moduleUrl: string, argvEntry: string | undefined): boolean {
  if (argvEntry === undefined) {
    return false;
  }
  return moduleUrl === pathToFileURL(resolve(argvEntry)).href;
}

if (isDirectExecution(import.meta.url, process.argv[1])) {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  runUpdateFormulaCli(repoRoot);
}