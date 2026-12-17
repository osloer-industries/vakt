import type { Command } from "commander";
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { AGENTS_DIR, expandHome, loadAgentConfig } from "../lib/config";
import { collectDoctorWarnings } from "../lib/doctor-checks";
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

      const warnings = collectDoctorWarnings(scanRoots(loadAgentConfig().paths, projects));

      console.log("\nvakt doctor\n");
      if (warnings.length === 0) {
        console.log(`  ${green("✓")}  No AGENTS.md issues found\n`);
        return;
      }
      for (const w of warnings) {
        console.log(`  ${yellow("⚠")}  ${w}`);
      }
      console.log();
      if (opts.strict) process.exit(1);
    });
}