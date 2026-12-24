import type { ExperimentResult } from "@langfuse/client";
import type { ApprovedBaselineFile } from "./results-loader";
import { EVALUATOR_VERSION } from "./floors";

type CaseMetadata = { case_id?: unknown };

export function assertBaselineVersions(
  baseline: ApprovedBaselineFile,
  datasetVersion: string | undefined,
): void {
  if (baseline.evaluator_version !== EVALUATOR_VERSION) {
    throw new Error(
      `Baseline evaluator_version ${baseline.evaluator_version} !== ${EVALUATOR_VERSION}`,
    );
  }
  if (
    datasetVersion !== undefined &&
    Date.parse(baseline.dataset_version) !== Date.parse(datasetVersion)
  ) {
    throw new Error("Dataset version differs from the approved baseline");
  }
}

export function findBaselineRegressions(
  result: ExperimentResult,
  baseline: ApprovedBaselineFile,
  passEvaluatorName: string,
): string[] {
  const current = new Map<string, boolean>();
  for (const row of result.itemResults) {
    const metadata = row.item.metadata as CaseMetadata | undefined;
    const caseId = metadata?.case_id;
    const scores = row.evaluations.filter((e) => e.name === passEvaluatorName);
    const only = scores[0];
    if (
      typeof caseId !== "string" ||
      current.has(caseId) ||
      scores.length !== 1 ||
      only === undefined ||
      (only.value !== 0 && only.value !== 1)
    ) {
      throw new Error("Incomplete, duplicate, or invalid case result");
    }
    current.set(caseId, only.value === 1);
  }

  const approved = baseline.cases;
  if (
    current.size !== Object.keys(approved).length ||
    Object.keys(approved).some((id) => !current.has(id))
  ) {
    throw new Error("Candidate and baseline contain different cases");
  }

  return Object.keys(approved).filter((id) => approved[id] && !current.get(id));
}