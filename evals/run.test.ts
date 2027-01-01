import { describe, it, expect } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { loadAllCases, assertUniqueIds } from "./load-cases";
import { runPolicyCase } from "./policy/harness";
import { runRouterCase } from "./router/harness";
import { rollupPolicy, rollupRouter, combineMetrics } from "./metrics";
import { writeEvalOutputs } from "./report";
import { ResultsSchema } from "./schema";

describe("eval runner integration", () => {
  it("runs seed policy and router cases", () => {
    const loaded = loadAllCases("all");
    assertUniqueIds(loaded);
    const verdicts = loaded.map((row) =>
      row.suite === "policy" ? runPolicyCase(row) : runRouterCase(row),
    );
    expect(verdicts.every((v) => v.pass)).toBe(true);
  });

  it("writes output artifacts", () => {
    const loaded = loadAllCases("all");
    const verdicts = loaded.map((row) =>
      row.suite === "policy" ? runPolicyCase(row) : runRouterCase(row),
    );
    const policyVerdicts = verdicts.filter((v) => v.suite === "policy");
    const routerVerdicts = verdicts.filter((v) => v.suite === "router");
    const policyMetrics = rollupPolicy(policyVerdicts);
    const routerMetrics = rollupRouter(routerVerdicts);
    const metrics = combineMetrics(policyMetrics, routerMetrics, verdicts);
    const results = ResultsSchema.parse({
      version: "1",
      generatedAt: new Date().toISOString(),
      cases: verdicts,
      suites: { policy: policyMetrics, router: routerMetrics },
      metrics,
    });
    const outDir = mkdtempSync(join(tmpdir(), "vakt-eval-"));
    try {
      writeEvalOutputs(results, outDir);
      expect(readFileSync(join(outDir, "results.json"), "utf-8")).toContain('"version": "1"');
      expect(readFileSync(join(outDir, "evals-summary.json"), "utf-8")).toContain("known_bad_recall");
      expect(readFileSync(join(outDir, "evals-report.md"), "utf-8")).toContain("# vakt eval report");
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});