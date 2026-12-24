#!/usr/bin/env bun
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assertUniqueIds, loadAllCases } from "./load-cases.ts";
import { combineMetrics, rollupPolicy, rollupRouter } from "./metrics.ts";
import { runPolicyCase } from "./policy/harness.ts";
import { writeEvalOutputs } from "./report.ts";
import { ResultsSchema, type PolicyCase, type RouterCase } from "./schema.ts";
import { runRouterCase } from "./router/harness.ts";

const OUT_DIR = join(import.meta.dir, "out");

function parseSuite(argv: string[]): "policy" | "router" | "all" {
  const idx = argv.indexOf("--suite");
  if (idx === -1) return "all";
  const value = argv[idx + 1];
  if (value === "policy" || value === "router" || value === "all") return value;
  throw new Error(`Invalid --suite value: ${value ?? "(missing)"}`);
}

function parseOut(argv: string[]): string {
  const idx = argv.indexOf("--out");
  if (idx === -1) return OUT_DIR;
  const value = argv[idx + 1];
  if (!value) throw new Error("--out requires a directory path");
  return value;
}

function writeBaselineIfRequested(argv: string[], cases: Array<{ id: string; pass: boolean }>): void {
  if (!argv.includes("--write-baseline")) return;
  const baseline = {
    run: "local-write-baseline",
    dataset_version: new Date().toISOString(),
    evaluator_version: "vakt-eval-v1" as const,
    cases: Object.fromEntries(cases.map((c) => [c.id, c.pass])),
  };
  writeFileSync(join(import.meta.dir, "approved-baseline.json"), `${JSON.stringify(baseline, null, 2)}\n`);
  console.log(`Wrote ${cases.length} case verdicts to evals/approved-baseline.json`);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const suite = parseSuite(argv);
  const outDir = parseOut(argv);

  const loaded = loadAllCases(suite);
  assertUniqueIds(loaded);

  const verdicts = loaded.map((row) => {
    if (row.suite === "policy") {
      return runPolicyCase(row as PolicyCase);
    }
    return runRouterCase(row as RouterCase);
  });

  const policyVerdicts = verdicts.filter((v) => v.suite === "policy");
  const routerVerdicts = verdicts.filter((v) => v.suite === "router");
  const policyMetrics = rollupPolicy(policyVerdicts);
  const routerMetrics = rollupRouter(routerVerdicts);
  const metrics = combineMetrics(policyMetrics, routerMetrics, verdicts);

  const results = ResultsSchema.parse({
    version: "1",
    generatedAt: new Date().toISOString(),
    cases: verdicts,
    suites: {
      policy: policyMetrics,
      router: routerMetrics,
    },
    metrics,
  });

  mkdirSync(outDir, { recursive: true });
  writeEvalOutputs(results, outDir);
  writeBaselineIfRequested(argv, verdicts);

  const failed = verdicts.filter((v) => !v.pass).length;
  console.log(
    `eval: ${verdicts.length} cases, ${failed} failed — decision_accuracy=${metrics.decision_accuracy.toFixed(4)} known_bad_recall=${metrics.known_bad_recall.toFixed(4)} routing_accuracy=${metrics.routing_accuracy.toFixed(4)}`,
  );
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});