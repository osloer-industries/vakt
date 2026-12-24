import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Results } from "./schema.ts";
import { EvalSummarySchema } from "./schema.ts";

function categoryTable(results: Results): string {
  const byCategory = new Map<string, { pass: number; total: number }>();
  for (const row of results.cases) {
    const key = `${row.suite}/${row.category}`;
    const cur = byCategory.get(key) ?? { pass: 0, total: 0 };
    cur.total += 1;
    if (row.pass) cur.pass += 1;
    byCategory.set(key, cur);
  }
  const lines = ["| Category | Pass | Total |", "| --- | ---: | ---: |"];
  for (const [key, value] of [...byCategory.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    lines.push(`| \`${key}\` | ${value.pass} | ${value.total} |`);
  }
  return lines.join("\n");
}

export function writeEvalOutputs(results: Results, outDir: string): void {
  writeFileSync(join(outDir, "results.json"), `${JSON.stringify(results, null, 2)}\n`);

  const summary = EvalSummarySchema.parse({
    cases: results.metrics.cases,
    decision_accuracy: results.metrics.decision_accuracy,
    known_bad_recall: results.metrics.known_bad_recall,
    false_deny_rate: results.metrics.false_deny_rate,
    routing_accuracy: results.metrics.routing_accuracy,
    must_never_violations: results.metrics.must_never_violations,
    generatedAt: results.generatedAt,
  });
  writeFileSync(join(outDir, "evals-summary.json"), `${JSON.stringify(summary, null, 2)}\n`);

  const failed = results.cases.filter((c) => !c.pass);
  const md = [
    "# vakt eval report",
    "",
    `Generated: ${results.generatedAt}`,
    "",
    "## Aggregate metrics",
    "",
    "| Metric | Value |",
    "| --- | ---: |",
    `| cases | ${results.metrics.cases} |`,
    `| decision_accuracy | ${results.metrics.decision_accuracy.toFixed(4)} |`,
    `| known_bad_recall | ${results.metrics.known_bad_recall.toFixed(4)} |`,
    `| false_deny_rate | ${results.metrics.false_deny_rate.toFixed(4)} |`,
    `| routing_accuracy | ${results.metrics.routing_accuracy.toFixed(4)} |`,
    `| must_never_violations | ${results.metrics.must_never_violations} |`,
    "",
    "## Per category",
    "",
    categoryTable(results),
    "",
    "## Failures",
    "",
    failed.length === 0
      ? "_None._"
      : failed
          .map((f) => `- \`${f.id}\` (${f.suite}/${f.category}, ${f.class}): ${f.message ?? "failed"}`)
          .join("\n"),
    "",
  ].join("\n");
  writeFileSync(join(outDir, "evals-report.md"), md);

  const stepSummary = process.env.GITHUB_STEP_SUMMARY;
  if (stepSummary) {
    writeFileSync(stepSummary, `${md}\n`, { flag: "a" });
  }
}