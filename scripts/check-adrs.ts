#!/usr/bin/env bun
/**
 * Validates every docs/adr/NNNN-*.md against the required ADR structure.
 * Run: bun run scripts/check-adrs.ts
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ADR_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "adr");
const REQUIRED_SECTIONS = ["## Status", "## Context", "## Decision", "## Consequences", "## Alternatives considered"];
const VALID_STATUSES    = ["proposed", "accepted", "deprecated", "superseded"];

let errors = 0;

function readFrontmatterScalar(block: string, key: string): string | undefined {
  for (const line of block.split("\n")) {
    if (line.startsWith(`${key}:`)) {
      return line.slice(key.length + 1).trim();
    }
  }
  return undefined;
}

function fail(file: string, msg: string): void {
  process.stderr.write(`  ✗  ${file}: ${msg}\n`);
  errors++;
}

const files = readdirSync(ADR_DIR)
  .filter((f) => /^\d{4}-/.test(f) && f.endsWith(".md"))
  .toSorted((a, b) => a.localeCompare(b));

if (files.length === 0) {
  process.stderr.write("check-adrs: no ADR files found in docs/adr/\n");
  process.exit(1);
}

for (const file of files) {
  const content = readFileSync(join(ADR_DIR, file), "utf-8");

  // Frontmatter
  const fm = /^---\n([\s\S]*?)\n---/.exec(content);
  if (!fm) {
    fail(file, "missing YAML frontmatter (expected --- block at top)");
    continue;
  }

  const fmText = fm[1];
  if (fmText === undefined) {
    fail(file, "empty YAML frontmatter block");
    continue;
  }
  const status = readFrontmatterScalar(fmText, "status")?.toLowerCase();
  const updated = readFrontmatterScalar(fmText, "updated");

  if (!status) fail(file, "frontmatter missing 'status' field");
  else if (!VALID_STATUSES.some(s => status.startsWith(s)))
    fail(file, `invalid status '${status}' — must be one of: ${VALID_STATUSES.join(", ")}`);

  if (!updated) fail(file, "frontmatter missing 'updated' field");
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(updated))
    fail(file, `invalid updated date '${updated}' — must be YYYY-MM-DD`);

  // Required sections
  for (const section of REQUIRED_SECTIONS) {
    if (!content.includes(section)) fail(file, `missing section '${section}'`);
  }
}

if (errors === 0) {
  process.stdout.write(`  ✓  ${files.length} ADR(s) valid\n`);
} else {
  process.stderr.write(`\n  ${errors} error(s) in ADR validation\n`);
  process.exit(1);
}
