import type { Command } from "commander";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { AGENTS_DIR, loadAgentConfig } from "../lib/config";
import { runInstructionChecks } from "../lib/instruction-checks";

const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;

export function registerDoctor(program: Command): void {
  program
    .command("doctor")
    .description("Check for AGENTS.md instruction issues (Claude Code suppressors, version)")
    .argument("[project...]", "Additional project roots to scan")
    .option("--strict", "Exit 1 when any finding is reported")
    .action((projects: string[], opts: { strict?: boolean }) => {
      if (!existsSync(join(AGENTS_DIR, "config.json"))) {
        console.error("Run 'vakt init' first");
        process.exit(1);
      }

      const config = loadAgentConfig();
      const findings = runInstructionChecks(config.paths, projects);

      console.log();
      console.log("vakt doctor — AGENTS.md / Claude Code");
      console.log(dim("vakt does not sync instructions; tools read AGENTS.md via open standards."));
      console.log();

      if (findings.length === 0) {
        console.log(`  ${green("✓")}  No instruction issues found`);
        console.log();
        return;
      }

      for (const f of findings) {
        const suffix = f.path ? dim(` (${f.path})`) : "";
        console.log(`  ${yellow("⚠")}  ${f.message}${suffix}`);
      }
      console.log();
      if (opts.strict) process.exit(1);
    });
}