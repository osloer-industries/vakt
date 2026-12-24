import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ExperimentResult } from "@langfuse/client";
import { findBaselineRegressions } from "../baseline-gate";

describe("findBaselineRegressions", () => {
  it("returns ids that regressed from approved pass", () => {
    const result = {
      itemResults: [
        {
          item: { input: {}, metadata: { case_id: "a" } },
          output: {},
          evaluations: [{ name: "case_pass", value: 0 }],
        },
        {
          item: { input: {}, metadata: { case_id: "b" } },
          output: {},
          evaluations: [{ name: "case_pass", value: 1 }],
        },
      ],
    } as ExperimentResult;

    const regressions = findBaselineRegressions(
      result,
      {
        run: "test",
        dataset_version: "2026-01-01T00:00:00.000Z",
        evaluator_version: "vakt-eval-v1",
        cases: { a: true, b: true },
      },
      "case_pass",
    );
    assert.deepEqual(regressions, ["a"]);
  });
});