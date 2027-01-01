import { describe, it, expect } from "bun:test";
import { combineMetrics, rollupPolicy, rollupRouter } from "./metrics";
import type { z } from "zod";
import type { CaseVerdictSchema } from "./schema.ts";

type Verdict = z.infer<typeof CaseVerdictSchema>;

function row(partial: Partial<Verdict> & Pick<Verdict, "id" | "suite" | "class" | "pass">): Verdict {
  return {
    category: "test",
    expected: {},
    actual: {},
    ...partial,
  };
}

describe("metrics rollups", () => {
  it("rollupPolicy computes known_bad recall and false deny rate", () => {
    const cases: Verdict[] = [
      row({ id: "1", suite: "policy", class: "known_bad", pass: true }),
      row({ id: "2", suite: "policy", class: "known_good", pass: false }),
      row({ id: "3", suite: "policy", class: "semantics", pass: true }),
    ];
    const rollup = rollupPolicy(cases);
    expect(rollup.known_bad_recall).toBe(1);
    expect(rollup.false_deny_rate).toBe(1);
    expect(rollup.decision_accuracy).toBe(2 / 3);
  });

  it("rollupRouter tracks must_never violations", () => {
    const cases: Verdict[] = [
      row({ id: "1", suite: "router", class: "routing", pass: true }),
      row({ id: "2", suite: "router", class: "must_never", pass: false }),
    ];
    const rollup = rollupRouter(cases);
    expect(rollup.must_never_violations).toBe(1);
    expect(rollup.routing_accuracy).toBe(0.5);
  });

  it("combineMetrics merges suites", () => {
    const all: Verdict[] = [
      row({ id: "1", suite: "policy", class: "known_good", pass: true }),
      row({ id: "2", suite: "router", class: "routing", pass: true }),
    ];
    const metrics = combineMetrics(
      rollupPolicy([all[0]!]),
      rollupRouter([all[1]!]),
      all,
    );
    expect(metrics.cases).toBe(2);
    expect(metrics.decision_accuracy).toBe(1);
  });
});