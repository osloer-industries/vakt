import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { checkFloors, DECISION_ACCURACY_FLOOR } from "../floors";

describe("checkFloors", () => {
  it("flags decision_accuracy below floor", () => {
    const violations = checkFloors({
      decision_accuracy: DECISION_ACCURACY_FLOOR - 0.01,
      known_bad_recall: 1,
      routing_accuracy: 1,
    });
    assert.equal(violations[0]?.metric, "decision_accuracy");
  });
});