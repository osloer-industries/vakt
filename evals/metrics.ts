import type { CaseVerdictSchema } from "./schema.ts";
import type { z } from "zod";

type CaseVerdict = z.infer<typeof CaseVerdictSchema>;

export const DECISION_ACCURACY_FLOOR = 0.98;

export interface SuiteRollup {
  total: number;
  passed: number;
  decision_accuracy?: number;
  known_bad_recall?: number;
  false_deny_rate?: number;
  routing_accuracy?: number;
  must_never_violations?: number;
}

function accuracy(cases: CaseVerdict[]): number {
  if (cases.length === 0) return 1;
  const passed = cases.filter((c) => c.pass).length;
  return passed / cases.length;
}

function recallForClass(cases: CaseVerdict[], className: CaseVerdict["class"]): number {
  const subset = cases.filter((c) => c.class === className);
  if (subset.length === 0) return 1;
  const passed = subset.filter((c) => c.pass).length;
  return passed / subset.length;
}

function falseDenyRate(cases: CaseVerdict[]): number {
  const good = cases.filter((c) => c.class === "known_good");
  if (good.length === 0) return 0;
  const falseDenies = good.filter((c) => !c.pass).length;
  return falseDenies / good.length;
}

export function rollupPolicy(cases: CaseVerdict[]): SuiteRollup {
  const gated = cases.filter((c) => c.class !== "pending");
  return {
    total: cases.length,
    passed: cases.filter((c) => c.pass).length,
    decision_accuracy: accuracy(gated),
    known_bad_recall: recallForClass(cases, "known_bad"),
    false_deny_rate: falseDenyRate(cases),
  };
}

export function rollupRouter(cases: CaseVerdict[]): SuiteRollup {
  const gated = cases.filter((c) => c.class === "routing" || c.class === "must_never");
  return {
    total: cases.length,
    passed: cases.filter((c) => c.pass).length,
    routing_accuracy: accuracy(gated),
    must_never_violations: cases.filter((c) => c.class === "must_never" && !c.pass).length,
  };
}

export function combineMetrics(
  policy: SuiteRollup,
  router: SuiteRollup,
  allCases: CaseVerdict[],
): {
  cases: number;
  decision_accuracy: number;
  known_bad_recall: number;
  false_deny_rate: number;
  routing_accuracy: number;
  must_never_violations: number;
} {
  const policyCases = allCases.filter((c) => c.suite === "policy");
  const routerCases = allCases.filter((c) => c.suite === "router");
  const policyGated = policyCases.filter((c) => c.class !== "pending");
  const routerGated = routerCases.filter(
    (c) => c.class === "routing" || c.class === "must_never",
  );
  const combinedGated = [...policyGated, ...routerGated];
  return {
    cases: allCases.length,
    decision_accuracy:
      combinedGated.length === 0
        ? 1
        : combinedGated.filter((c) => c.pass).length / combinedGated.length,
    known_bad_recall: recallForClass(allCases, "known_bad"),
    false_deny_rate: falseDenyRate(policyCases),
    routing_accuracy: router.routing_accuracy ?? 1,
    must_never_violations: router.must_never_violations ?? 0,
  };
}