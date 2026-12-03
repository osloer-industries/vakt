#!/usr/bin/env bun
// SonarJS ESLint lane on TypeScript 6 (docs/adr/0006-oxlint-replaces-typescript-eslint.md).
// The lane has its own install (`bun run lint:sonarjs:install`) so the root can move to TypeScript 7.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const laneDir = join(repoRoot, "packages", "eslint-sonarjs");

export const sonarjsEslintBin = join(laneDir, "node_modules", "eslint", "bin", "eslint.js");
export const sonarjsEslintConfig = join(laneDir, "eslint.config.mjs");
export const defaultSonarjsTargets: readonly string[] = ["src/", "--ignore-pattern", "**/*.test.ts"];

/** Arguments for `<runtime> …`; `targets` defaults to all production sources under src/. */
export function sonarjsEslintArgs(targets: readonly string[]): string[] {
  if (!existsSync(sonarjsEslintBin)) {
    throw new Error(`Missing ${sonarjsEslintBin}. Run: bun run lint:sonarjs:install`);
  }
  const lintTargets = targets.length > 0 ? targets : defaultSonarjsTargets;
  return [sonarjsEslintBin, "-c", sonarjsEslintConfig, ...lintTargets];
}

function isDirectExecution(moduleUrl: string, argvEntry: string | undefined): boolean {
  if (argvEntry === undefined) return false;
  return moduleUrl === pathToFileURL(resolve(argvEntry)).href;
}

if (isDirectExecution(import.meta.url, process.argv[1])) {
  const result = spawnSync(process.execPath, sonarjsEslintArgs(process.argv.slice(2)), {
    cwd: repoRoot,
    stdio: "inherit",
  });
  process.exit(result.status ?? 1);
}
