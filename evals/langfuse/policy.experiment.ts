import type { ExperimentItem, RunnerContext } from "@langfuse/client";
import {
  casePassEvaluator,
  decisionAccuracyRunEvaluator,
  exactMatchEvaluator,
  falseDenyRateRunEvaluator,
  knownBadOkEvaluator,
  knownBadRecallRunEvaluator,
} from "./evaluators";
import { loadBaseline, loadResults, verdictById } from "./results-loader";
import { throwOnRegression } from "./regression";

type CaseMetadata = { case_id?: unknown };

function caseIdFromItem(item: ExperimentItem): string {
  const metadata = item.metadata as CaseMetadata | undefined;
  if (typeof metadata?.case_id === "string") return metadata.case_id;
  throw new Error("Dataset item missing metadata.case_id");
}

export async function experiment(context: RunnerContext) {
  const results = loadResults();
  const baseline = loadBaseline();

  const result = await context.runExperiment({
    name: "vakt-policy-corpus",
    task: async (item) => {
      const caseId = caseIdFromItem(item);
      const row = verdictById(results, caseId);
      if (!row || row.suite !== "policy") {
        throw new Error(`No policy result for case ${caseId}`);
      }
      const actual = row.actual as { decision?: string };
      return {
        decision: actual.decision,
        pass: row.pass,
      };
    },
    evaluators: [exactMatchEvaluator, casePassEvaluator, knownBadOkEvaluator],
    runEvaluators: [
      decisionAccuracyRunEvaluator,
      knownBadRecallRunEvaluator,
      falseDenyRateRunEvaluator,
    ],
  });

  throwOnRegression({ result, baseline, results, context });
  return result;
}