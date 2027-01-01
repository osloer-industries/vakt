import { readFileSync } from "node:fs";
import { BASELINE_PATH, RESULTS_PATH } from "./paths";

export interface CaseVerdict {
  id: string;
  suite: "policy" | "router";
  category: string;
  class: string;
  pass: boolean;
  expected: unknown;
  actual: unknown;
}

export interface ResultsFile {
  version: string;
  generatedAt: string;
  cases: CaseVerdict[];
  metrics: {
    cases: number;
    decision_accuracy: number;
    known_bad_recall: number;
    false_deny_rate: number;
    routing_accuracy: number;
    must_never_violations: number;
  };
}

export interface ApprovedBaselineFile {
  run: string;
  dataset_version: string;
  evaluator_version: string;
  cases: Record<string, boolean>;
}

export function loadResults(path: string = RESULTS_PATH): ResultsFile {
  return JSON.parse(readFileSync(path, "utf-8")) as ResultsFile;
}

export function loadBaseline(path: string = BASELINE_PATH): ApprovedBaselineFile {
  return JSON.parse(readFileSync(path, "utf-8")) as ApprovedBaselineFile;
}

export function verdictById(results: ResultsFile, id: string): CaseVerdict | undefined {
  return results.cases.find((row) => row.id === id);
}