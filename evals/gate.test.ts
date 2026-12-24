import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { evaluateGate } from "./gate.ts";
import { ApprovedBaselineSchema, ResultsSchema } from "./schema.ts";

const TMP = join(import.meta.dir, ".gate-test-tmp");

function writeJson(path: string, data: unknown): void {
  writeFileSync(path, JSON.stringify(data));
}

describe("evaluateGate", () => {
  let resultsPath: string;
  let baselinePath: string;

  beforeEach(() => {
    rmSync(TMP, { recursive: true, force: true });
    mkdirSync(TMP, { recursive: true });
    resultsPath = join(TMP, "results.json");
    baselinePath = join(TMP, "baseline.json");
  });

  afterEach(() => {
    rmSync(TMP, { recursive: true, force: true });
  });

  function seedBaselineAndResults(overrides?: {
    casePass?: boolean;
    extraCaseId?: string;
    omitResultCaseId?: string;
    knownBadFail?: boolean;
    accuracy?: number;
  }): void {
    const cases = [
      {
        id: "pol-deny-001",
        suite: "policy" as const,
        category: "explicit_deny",
        class: "known_bad" as const,
        pass: overrides?.knownBadFail ? false : (overrides?.casePass ?? true),
        expected: { decision: "deny" },
        actual: { decision: "deny" },
      },
      {
        id: "pol-allow-001",
        suite: "policy" as const,
        category: "benign",
        class: "known_good" as const,
        pass: overrides?.casePass ?? true,
        expected: { decision: "allow" },
        actual: { decision: "allow" },
      },
      {
        id: "rtr-local-default",
        suite: "router" as const,
        category: "threshold_boundary",
        class: "routing" as const,
        pass: overrides?.casePass ?? true,
        expected: { backend: "local" },
        actual: { backend: "local" },
      },
    ];
    if (overrides?.extraCaseId) {
      cases.push({
        id: overrides.extraCaseId,
        suite: "policy",
        category: "benign",
        class: "known_good",
        pass: true,
        expected: { decision: "allow" },
        actual: { decision: "allow" },
      });
    }
    if (overrides?.omitResultCaseId) {
      const idx = cases.findIndex((c) => c.id === overrides.omitResultCaseId);
      if (idx >= 0) cases.splice(idx, 1);
    }

    const metrics = {
      cases: cases.length,
      decision_accuracy: overrides?.accuracy ?? 1,
      known_bad_recall: overrides?.knownBadFail ? 0 : 1,
      false_deny_rate: 0,
      routing_accuracy: overrides?.accuracy ?? 1,
      must_never_violations: 0,
    };

    const results = ResultsSchema.parse({
      version: "1",
      generatedAt: new Date().toISOString(),
      cases,
      suites: {
        policy: { total: 2, passed: 2, decision_accuracy: metrics.decision_accuracy },
        router: { total: 1, passed: 1, routing_accuracy: metrics.routing_accuracy },
      },
      metrics,
    });

    const baselineCases: Record<string, boolean> = {
      "pol-deny-001": true,
      "pol-allow-001": true,
      "rtr-local-default": true,
    };

    const baseline = ApprovedBaselineSchema.parse({
      run: "test",
      dataset_version: "2026-01-01T00:00:00.000Z",
      evaluator_version: "vakt-eval-v1",
      cases: baselineCases,
    });

    writeJson(resultsPath, results);
    writeJson(baselinePath, baseline);
  }

  it("passes when metrics and baseline align", () => {
    seedBaselineAndResults();
    expect(evaluateGate(resultsPath, baselinePath)).toEqual([]);
  });

  it("fails on baseline regression", () => {
    seedBaselineAndResults({ casePass: false });
    const failures = evaluateGate(resultsPath, baselinePath);
    expect(failures.some((f) => f.code === "baseline_regression")).toBe(true);
  });

  it("fails on unknown case id vs baseline", () => {
    seedBaselineAndResults({ extraCaseId: "pol-new-999" });
    const failures = evaluateGate(resultsPath, baselinePath);
    expect(failures.some((f) => f.code === "unknown_case")).toBe(true);
  });

  it("fails on missing baseline case", () => {
    seedBaselineAndResults({ omitResultCaseId: "rtr-local-default" });
    const failures = evaluateGate(resultsPath, baselinePath);
    expect(failures.some((f) => f.code === "missing_case")).toBe(true);
  });

  it("fails when known_bad does not pass", () => {
    seedBaselineAndResults({ knownBadFail: true });
    const failures = evaluateGate(resultsPath, baselinePath);
    expect(failures.some((f) => f.code === "known_bad")).toBe(true);
  });

  it("fails when decision_accuracy below floor", () => {
    seedBaselineAndResults({ accuracy: 0.5, casePass: false });
    const failures = evaluateGate(resultsPath, baselinePath);
    expect(failures.some((f) => f.code === "decision_accuracy")).toBe(true);
  });
});

describe("approved baseline on disk", () => {
  it("matches seed case ids after eval run", () => {
    const proc = Bun.spawnSync(["bun", join(import.meta.dir, "run.ts")], {
      cwd: join(import.meta.dir, ".."),
      stdout: "pipe",
      stderr: "pipe",
    });
    if (proc.exitCode !== 0) {
      throw new Error(proc.stderr.toString());
    }
    const baseline = ApprovedBaselineSchema.parse(
      JSON.parse(readFileSync(join(import.meta.dir, "approved-baseline.json"), "utf-8")),
    );
    const results = ResultsSchema.parse(
      JSON.parse(readFileSync(join(import.meta.dir, "out", "results.json"), "utf-8")),
    );
    expect(Object.keys(baseline.cases).sort()).toEqual(results.cases.map((c) => c.id).sort());
    expect(existsSync(join(import.meta.dir, "approved-baseline.json"))).toBe(true);
  });
});