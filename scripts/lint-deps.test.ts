import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "bun:test";

import { resolveCiBinary } from "./ci-env.ts";

import { config as depcruiseRules } from "../.dependency-cruiser.ts";

import { depcruiseConfigFileName, evaluateDepcruiseGate, runLintDepsCli } from "./lint-deps.ts";

const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));

describe("evaluateDepcruiseGate", () => {
  test("accepts a non-empty cruise summary", () => {
    expect(evaluateDepcruiseGate('{"summary":{"totalCruised":12,"error":0,"warn":0}}')).toEqual({
      ok: true,
    });
  });

  test("rejects zero modules cruised", () => {
    const result = evaluateDepcruiseGate('{"summary":{"totalCruised":0,"error":0,"warn":0}}');
    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("expected gate to reject zero modules cruised");
    }
    expect(result.message).toMatch(/0 modules/);
  });

  test("rejects missing totalCruised", () => {
    const result = evaluateDepcruiseGate('{"summary":{"error":0}}');
    expect(result.ok).toBe(false);
  });

  test("rejects invalid JSON via CLI boundary", async () => {
    const code = await runLintDepsCli([], {
      runJson: () => Promise.resolve({ status: 0, stdout: "not-json", stderr: "" }),
      runErr: () => Promise.resolve(0),
    });
    expect(code).toBe(1);
  });

  test("throws on non-object JSON", () => {
    expect(() => evaluateDepcruiseGate("[]")).toThrow(/not an object/);
  });

  test("throws on invalid summary shape", () => {
    expect(() => evaluateDepcruiseGate('{"summary":"bad"}')).toThrow(/summary was not an object/);
  });
});

describe("runLintDepsCli", () => {
  test("fails when zero modules are cruised", async () => {
    const code = await runLintDepsCli(["src"], {
      runJson: () => Promise.resolve({ status: 0, stdout: '{"summary":{"totalCruised":0}}', stderr: "" }),
      runErr: () => Promise.resolve(0),
    });
    expect(code).toBe(1);
  });

  test("returns depcruise err output status on violations", async () => {
    const code = await runLintDepsCli([], {
      runJson: () => Promise.resolve({ status: 0, stdout: '{"summary":{"totalCruised":12}}', stderr: "" }),
      runErr: () => Promise.resolve(2),
    });
    expect(code).toBe(2);
  });

  test("returns json status when err output passes but json failed", async () => {
    const code = await runLintDepsCli([], {
      runJson: () => Promise.resolve({ status: 3, stdout: '{"summary":{"totalCruised":12}}', stderr: "warn\n" }),
      runErr: () => Promise.resolve(0),
    });
    expect(code).toBe(3);
  });

  test("succeeds when json and err outputs pass", async () => {
    const code = await runLintDepsCli([], {
      runJson: () =>
        Promise.resolve({
          status: 0,
          stdout: '{"summary":{"totalCruised":12,"error":0,"warn":1}}',
          stderr: "",
        }),
      runErr: () => Promise.resolve(0),
    });
    expect(code).toBe(0);
  });
});

describe("dependency-cruiser rule set", () => {
  test("matches typescript-node-template forbidden rules", () => {
    const forbidden = depcruiseRules.forbidden;
    expect(forbidden).toBeDefined();
    if (forbidden === undefined) {
      throw new Error("forbidden rules missing from dependency-cruiser config");
    }
    expect(forbidden.map((rule) => rule.name)).toEqual([
      "no-circular",
      "src-not-scripts",
      "not-to-unresolvable",
      "src-not-to-dev-dep",
      "no-orphans",
    ]);
  });
});

describe("runLintDepsCli integration", () => {
  test("uses the TypeScript dependency-cruiser config at the repo root", () => {
    expect(depcruiseConfigFileName).toBe(".dependency-cruiser.ts");
    expect(existsSync(join(repoRoot, depcruiseConfigFileName))).toBe(true);
    expect(existsSync(join(repoRoot, ".dependency-cruiser.cjs"))).toBe(false);
  });

  test("cruises the vakt graph via dependency-cruiser API", () => {
    const nodeBin = resolveCiBinary("node");
    try {
      execFileSync(
        nodeBin,
        ["--experimental-strip-types", join(repoRoot, "scripts/lint-deps.ts")],
        { cwd: repoRoot, stdio: "pipe" },
      );
    } catch (error: unknown) {
      if (
        error !== null
        && typeof error === "object"
        && "status" in error
        && typeof error.status === "number"
      ) {
        expect(error.status).toBe(0);
        return;
      }
      throw error;
    }
  }, 120_000);
});