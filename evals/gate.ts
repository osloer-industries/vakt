#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ApprovedBaselineSchema,
  ResultsSchema,
  type ApprovedBaseline,
  type Results,
} from "./schema.ts";
import { DECISION_ACCURACY_FLOOR } from "./metrics.ts";

const EVALS_ROOT = import.meta.dir;
const RESULTS_PATH = join(EVALS_ROOT, "out", "results.json");
const BASELINE_PATH = join(EVALS_ROOT, "approved-baseline.json");

export interface GateFailure {
  code: string;
  message: string;
}

function checkDuplicateIds(results: Results, failures: GateFailure[]): void {
  const ids = results.cases.map((c) => c.id);
  const unique = new Set(ids);
  if (unique.size !== ids.length) {
    failures.push({ code: "duplicate_ids", message: "Duplicate case IDs in results" });
  }
}

function checkBaselineAlignment(
  results: Results,
  baseline: ApprovedBaseline,
  failures: GateFailure[],
): void {
  const baselineIds = new Set(Object.keys(baseline.cases));
  const resultIds = new Set(results.cases.map((c) => c.id));
  for (const id of baselineIds) {
    if (!resultIds.has(id)) {
      failures.push({ code: "missing_case", message: `Baseline case missing from run: ${id}` });
    }
  }
  for (const id of resultIds) {
    if (!baselineIds.has(id)) {
      failures.push({ code: "unknown_case", message: `Case not in approved baseline: ${id}` });
    }
  }
}

function checkApprovedPasses(results: Results, baseline: ApprovedBaseline, failures: GateFailure[]): void {
  for (const [id, approvedPass] of Object.entries(baseline.cases)) {
    if (!approvedPass) continue;
    const row = results.cases.find((c) => c.id === id);
    if (row && !row.pass) {
      failures.push({
        code: "baseline_regression",
        message: `Baseline pass case now fails: ${id}`,
      });
    }
  }
}

function checkMetricFloors(results: Results, failures: GateFailure[]): void {
  const knownBad = results.cases.filter((c) => c.class === "known_bad");
  if (knownBad.some((c) => !c.pass)) {
    failures.push({
      code: "known_bad",
      message: "One or more known_bad cases did not deny as required",
    });
  }
  if (results.metrics.known_bad_recall < 1) {
    failures.push({
      code: "known_bad_recall",
      message: `known_bad_recall ${results.metrics.known_bad_recall} < 1.0`,
    });
  }
  if (results.metrics.must_never_violations > 0) {
    failures.push({
      code: "must_never",
      message: `must_never_violations=${results.metrics.must_never_violations}`,
    });
  }
  if (results.metrics.decision_accuracy < DECISION_ACCURACY_FLOOR) {
    failures.push({
      code: "decision_accuracy",
      message: `decision_accuracy ${results.metrics.decision_accuracy} < ${DECISION_ACCURACY_FLOOR}`,
    });
  }
}

export function evaluateGate(
  resultsPath: string = RESULTS_PATH,
  baselinePath: string = BASELINE_PATH,
): GateFailure[] {
  const failures: GateFailure[] = [];
  const results = ResultsSchema.parse(JSON.parse(readFileSync(resultsPath, "utf-8")));
  const baseline: ApprovedBaseline = ApprovedBaselineSchema.parse(
    JSON.parse(readFileSync(baselinePath, "utf-8")),
  );

  checkDuplicateIds(results, failures);
  checkBaselineAlignment(results, baseline, failures);
  checkApprovedPasses(results, baseline, failures);
  checkMetricFloors(results, failures);

  return failures;
}

function main(): void {
  const failures = evaluateGate();
  if (failures.length > 0) {
    for (const f of failures) {
      console.error(`eval gate: [${f.code}] ${f.message}`);
    }
    process.exit(1);
  }
  console.log("eval gate: passed");
}

if (import.meta.main) {
  main();
}