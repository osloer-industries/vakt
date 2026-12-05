import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "bun:test";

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
    expect(result).toMatchObject({
      ok: false,
      message: expect.stringMatching(/0 modules/),
    });
  });

  test("rejects missing totalCruised", () => {
    const result = evaluateDepcruiseGate('{"summary":{"error":0}}');
    expect(result.ok).toBe(false);
  });

  test("rejects invalid JSON", () => {
    const result = evaluateDepcruiseGate("not-json");
    expect(result.ok).toBe(false);
  });

  test("rejects non-object JSON", () => {
    const result = evaluateDepcruiseGate("[]");
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/not an object/) });
  });

  test("rejects invalid summary shape", () => {
    const result = evaluateDepcruiseGate('{"summary":"bad"}');
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/summary was not an object/) });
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

describe("runLintDepsCli integration", () => {
  test("uses the TypeScript dependency-cruiser config at the repo root", () => {
    expect(depcruiseConfigFileName).toBe(".dependency-cruiser.ts");
    expect(existsSync(join(repoRoot, depcruiseConfigFileName))).toBe(true);
    expect(existsSync(join(repoRoot, ".dependency-cruiser.cjs"))).toBe(false);
  });

  test("cruises the vakt graph via dependency-cruiser API", async () => {
    const code = await runLintDepsCli([]);
    expect(code).toBe(0);
  }, 120_000);
});