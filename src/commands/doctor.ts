import type { Command } from "commander";
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { AGENTS_DIR, expandHome, loadAgentConfig } from "../lib/config";
import { collectDoctorWarnings } from "../lib/doctor-checks";
import { runDoctorSecurityScan, runDoctorSnykScan } from "../lib/doctor-security";
import type { DoctorCommandOptions } from "../lib/schemas";

const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;

function scanRoots(paths: Record<string, string>, extra: string[]): string[] {
  const roots = extra.map((p) => resolve(expandHome(p)));
  const code = paths.code;
  if (code) {
    const codeRoot = resolve(expandHome(code));
    try {
      if (statSync(codeRoot).isDirectory()) roots.push(codeRoot);
    } catch {
      // skip
    }
  }
  return roots;
}

function printWarnings(warnings: string[]): void {
  for (const w of warnings) {
    console.log(`  ${yellow("⚠")}  ${w}`);
  }
}

export function registerDoctor(program: Command): void {
  program
    .command("doctor")
    .description("Warn when Claude Code setup silences AGENTS.md; optional security scans")
    .argument("[project...]", "Extra project roots to scan")
    .option("--strict", "Exit 1 when any warning is reported")
    .option("--security", "Offline skill & MCP security scan (allowed-tools, Unicode, registry, tools/list pins)")
    .option("--snyk", "Optional pass via snyk-agent-scan when installed and SNYK_TOKEN is set")
    .action((projects: string[], opts: DoctorCommandOptions): void => {
      if (!existsSync(join(AGENTS_DIR, "config.json"))) {
        console.error("Run 'vakt init' first");
        process.exit(1);
      }

      const extended = Boolean(opts.security) || Boolean(opts.snyk);
      const warnings = collectDoctorWarnings(scanRoots(loadAgentConfig().paths, projects));
      let exitStrict = false;

      console.log("\nvakt doctor\n");

      if (!extended) {
        if (warnings.length === 0) {
          console.log(`  ${green("✓")}  No AGENTS.md issues found\n`);
          return;
        }
        printWarnings(warnings);
        console.log();
        if (opts.strict) process.exit(1);
        return;
      }

      printWarnings(warnings);

      if (opts.security) {
        const sec = runDoctorSecurityScan();
        warnings.push(...sec.warnings);
        if (sec.strict) exitStrict = true;
      }

      if (opts.snyk) {
        const snyk = runDoctorSnykScan();
        warnings.push(...snyk.warnings);
        if (snyk.strict) exitStrict = true;
      }

      if (warnings.length === 0) {
        console.log(`  ${green("✓")}  No issues found\n`);
        return;
      }

      if (opts.strict || exitStrict) process.exit(1);
    });
}