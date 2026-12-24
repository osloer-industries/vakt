import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  exactMatchEvaluator,
  knownBadOkEvaluator,
  mustNeverOkEvaluator,
  routingAccuracyRunEvaluator,
} from "../evaluators";
import type { ExperimentItemResult } from "@langfuse/client";

describe("evaluators", () => {
  it("exact_match passes when decision matches", async () => {
    const out = await exactMatchEvaluator({
      input: {},
      output: { decision: "deny" },
      expectedOutput: { decision: "deny" },
    });
    assert.equal(out.name, "exact_match");
    assert.equal(out.value, 1);
  });

  it("known_bad_ok requires deny", async () => {
    const fail = await knownBadOkEvaluator({
      input: {},
      output: { pass: true, decision: "allow" },
      metadata: { class: "known_bad" },
    });
    assert.equal(fail.value, 0);
    const ok = await knownBadOkEvaluator({
      input: {},
      output: { pass: true, decision: "deny" },
      metadata: { class: "known_bad" },
    });
    assert.equal(ok.value, 1);
  });

  it("must_never_ok checks pass flag", async () => {
    const out = await mustNeverOkEvaluator({
      input: {},
      output: { pass: false },
      metadata: { class: "must_never" },
    });
    assert.equal(out.value, 0);
  });

  it("routing_accuracy averages gated router rows", async () => {
    const itemResults = [
      {
        item: {
          input: {},
          metadata: { suite: "router", class: "routing" },
        },
        output: {},
        evaluations: [{ name: "exact_match", value: 1 }],
      },
      {
        item: {
          input: {},
          metadata: { suite: "router", class: "routing" },
        },
        output: {},
        evaluations: [{ name: "exact_match", value: 0 }],
      },
    ] as ExperimentItemResult[];
    const out = await routingAccuracyRunEvaluator({ itemResults });
    assert.equal(out.name, "routing_accuracy");
    assert.equal(out.value, 0.5);
  });
});