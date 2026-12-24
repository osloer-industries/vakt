export const DECISION_ACCURACY_FLOOR = 0.98;
export const KNOWN_BAD_RECALL_FLOOR = 1;
export const ROUTING_ACCURACY_FLOOR = 0.98;
export const EVALUATOR_VERSION = "vakt-eval-v1";

export interface FloorViolation {
  metric: string;
  value: number;
  floor: number;
}

export function checkFloors(metrics: {
  decision_accuracy: number;
  known_bad_recall: number;
  routing_accuracy: number;
}): FloorViolation[] {
  const violations: FloorViolation[] = [];
  if (metrics.decision_accuracy < DECISION_ACCURACY_FLOOR) {
    violations.push({
      metric: "decision_accuracy",
      value: metrics.decision_accuracy,
      floor: DECISION_ACCURACY_FLOOR,
    });
  }
  if (metrics.known_bad_recall < KNOWN_BAD_RECALL_FLOOR) {
    violations.push({
      metric: "known_bad_recall",
      value: metrics.known_bad_recall,
      floor: KNOWN_BAD_RECALL_FLOOR,
    });
  }
  if (metrics.routing_accuracy < ROUTING_ACCURACY_FLOOR) {
    violations.push({
      metric: "routing_accuracy",
      value: metrics.routing_accuracy,
      floor: ROUTING_ACCURACY_FLOOR,
    });
  }
  return violations;
}