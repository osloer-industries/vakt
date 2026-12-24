import { RegressionError, type ExperimentResult } from "@langfuse/client";
import { findBaselineRegressions, assertBaselineVersions } from "./baseline-gate";
import { checkFloors } from "./floors";
import type { ApprovedBaselineFile, ResultsFile } from "./results-loader";

export function throwOnRegression(params: {
  result: ExperimentResult;
  baseline: ApprovedBaselineFile;
  results: ResultsFile;
  datasetVersion?: string;
}): void {
  const { result, baseline, results, datasetVersion } = params;
  assertBaselineVersions(baseline, datasetVersion);

  const regressions = findBaselineRegressions(result, baseline, "case_pass");
  if (regressions.length > 0) {
    console.error("Newly failing baseline cases:", regressions.join(", "));
    throw new RegressionError({
      result,
      metric: "baseline_regression",
      value: regressions.length,
      threshold: 0,
    });
  }

  const floorMetrics = {
    decision_accuracy: results.metrics.decision_accuracy,
    known_bad_recall: results.metrics.known_bad_recall,
    routing_accuracy: results.metrics.routing_accuracy,
  };
  const violations = checkFloors(floorMetrics);
  if (violations.length > 0) {
    const violation = violations[0];
    const fromRun = result.runEvaluations.find((e) => e.name === violation.metric)?.value;
    const value = typeof fromRun === "number" ? fromRun : violation.value;
    throw new RegressionError({
      result,
      metric: violation.metric,
      value,
      threshold: violation.floor,
    });
  }
}