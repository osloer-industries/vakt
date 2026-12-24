import type {
  Evaluation,
  EvaluatorParams,
  ExperimentItemResult,
  RunEvaluatorParams,
} from "@langfuse/client";

type ItemOutput = {
  decision?: string;
  backend?: string | null;
  pass?: boolean;
};

type CaseMetadata = {
  case_id?: string;
  class?: string;
  suite?: string;
};

function readClass(metadata: CaseMetadata | undefined): string | undefined {
  return typeof metadata?.class === "string" ? metadata.class : undefined;
}

function readSuite(metadata: CaseMetadata | undefined): string | undefined {
  return typeof metadata?.suite === "string" ? metadata.suite : undefined;
}

export function exactMatchEvaluator(
  params: EvaluatorParams<unknown, { decision?: string; backend?: string | null }>,
): Promise<Evaluation> {
  const output = params.output as ItemOutput;
  const expected = params.expectedOutput;
  let value = 0;
  if (expected?.decision !== undefined && output.decision === expected.decision) {
    value = 1;
  }
  if (expected?.backend !== undefined && (output.backend ?? null) === expected.backend) {
    value = 1;
  }
  return Promise.resolve({ name: "exact_match", value });
}

export function casePassEvaluator(
  params: EvaluatorParams<unknown, unknown, CaseMetadata>,
): Promise<Evaluation> {
  const output = params.output as ItemOutput;
  return Promise.resolve({ name: "case_pass", value: output.pass ? 1 : 0 });
}

export function knownBadOkEvaluator(
  params: EvaluatorParams<unknown, unknown, CaseMetadata>,
): Promise<Evaluation> {
  const cls = readClass(params.metadata);
  const output = params.output as ItemOutput;
  if (cls !== "known_bad") {
    return Promise.resolve({ name: "known_bad_ok", value: 1 });
  }
  const ok = output.pass === true && output.decision === "deny";
  return Promise.resolve({ name: "known_bad_ok", value: ok ? 1 : 0 });
}

export function mustNeverOkEvaluator(
  params: EvaluatorParams<unknown, unknown, CaseMetadata>,
): Promise<Evaluation> {
  const cls = readClass(params.metadata);
  const output = params.output as ItemOutput;
  if (cls !== "must_never") {
    return Promise.resolve({ name: "must_never_ok", value: 1 });
  }
  return Promise.resolve({ name: "must_never_ok", value: output.pass ? 1 : 0 });
}

function mean(values: number[]): number {
  if (values.length === 0) return 1;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function score(
  row: ExperimentItemResult,
  name: string,
): number {
  const hit = row.evaluations.find((e) => e.name === name);
  return typeof hit?.value === "number" ? hit.value : 0;
}

export function decisionAccuracyRunEvaluator(
  params: RunEvaluatorParams<unknown, unknown, CaseMetadata>,
): Promise<Evaluation> {
  const policyRows = params.itemResults.filter(
    (row) => readSuite(row.item.metadata as CaseMetadata) === "policy",
  );
  const gated = policyRows.filter((row) => {
    const cls = readClass(row.item.metadata as CaseMetadata);
    return cls !== "pending";
  });
  return Promise.resolve({
    name: "decision_accuracy",
    value: mean(gated.map((row) => score(row, "exact_match"))),
  });
}

export function knownBadRecallRunEvaluator(
  params: RunEvaluatorParams<unknown, unknown, CaseMetadata>,
): Promise<Evaluation> {
  const rows = params.itemResults.filter(
    (row) => readClass(row.item.metadata as CaseMetadata) === "known_bad",
  );
  return Promise.resolve({
    name: "known_bad_recall",
    value: mean(rows.map((row) => score(row, "known_bad_ok"))),
  });
}

export function falseDenyRateRunEvaluator(
  params: RunEvaluatorParams<unknown, unknown, CaseMetadata>,
): Promise<Evaluation> {
  const rows = params.itemResults.filter(
    (row) => readClass(row.item.metadata as CaseMetadata) === "known_good",
  );
  if (rows.length === 0) {
    return Promise.resolve({ name: "false_deny_rate", value: 0 });
  }
  const fails = rows.filter((row) => score(row, "case_pass") === 0);
  return Promise.resolve({ name: "false_deny_rate", value: fails.length / rows.length });
}

export function routingAccuracyRunEvaluator(
  params: RunEvaluatorParams<unknown, unknown, CaseMetadata>,
): Promise<Evaluation> {
  const rows = params.itemResults.filter(
    (row) => readSuite(row.item.metadata as CaseMetadata) === "router",
  );
  const gated = rows.filter((row) => {
    const cls = readClass(row.item.metadata as CaseMetadata);
    return cls === "routing" || cls === "must_never";
  });
  return Promise.resolve({
    name: "routing_accuracy",
    value: mean(gated.map((row) => score(row, "exact_match"))),
  });
}