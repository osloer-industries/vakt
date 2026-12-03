import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test, describe } from "bun:test";
import { sonarjsEslintArgs } from "./lint-sonarjs.ts";

const repoRoot = resolve(import.meta.dir, "..");
const oxlintConfig = join(repoRoot, ".oxlintrc.json");
const oxlintExecutable = join(repoRoot, "node_modules", ".bin", "oxlint");

type CommandResult = {
  status: number;
  output: string;
};

function execCommand(command: string, args: readonly string[], cwd: string): CommandResult {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  return {
    status: result.status ?? 1,
    output: `${stdout}${stderr}`,
  };
}

function outputContainsRuleId(output: string, ruleId: string): boolean {
  if (output.includes(ruleId)) {
    return true;
  }
  const slash = ruleId.indexOf("/");
  if (slash === -1) {
    return output.includes(`(${ruleId})`) || output.includes(ruleId);
  }
  const plugin = ruleId.slice(0, slash);
  const rule = ruleId.slice(slash + 1);
  return output.includes(`${plugin}(${rule})`);
}

function assertLintReportsRule(result: CommandResult, expectedRuleId: string): void {
  expect(result.status).toBe(1);
  expect(outputContainsRuleId(result.output, expectedRuleId)).toBe(true);
}

function runOxlintOnFile(filePath: string): CommandResult {
  return execCommand(oxlintExecutable, ["-c", oxlintConfig, filePath], repoRoot);
}

function writeTempOxlintSource(source: string, fileName: string): { filePath: string; cleanup: () => void } {
  const tempDir = mkdtempSync(join(tmpdir(), "gate-self-ox-"));
  const filePath = join(tempDir, fileName);
  writeFileSync(filePath, source, "utf8");
  return {
    filePath,
    cleanup: () => {
      rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

/** Type-aware rules need the file inside the tsconfig project, so write it under src/. */
function writeTempSrcSource(source: string, fileName: string): { filePath: string; cleanup: () => void } {
  const tempDir = mkdtempSync(join(repoRoot, "src", "gate-self-tmp-"));
  const filePath = join(tempDir, fileName);
  writeFileSync(filePath, source, "utf8");
  return {
    filePath,
    cleanup: () => {
      rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

function runSonarjsOnFile(filePath: string): CommandResult {
  return execCommand(process.execPath, sonarjsEslintArgs([filePath]), repoRoot);
}

const consistentTypeAssertionsRule = "typescript/consistent-type-assertions";

describe("gate self-tests (oxlint escape hatches)", () => {
  test.each([
    ["explicit any", "export const value: any = 1;\n", "any.ts", "typescript/no-explicit-any"],
    [
      "ts-ignore",
      "// @ts-ignore\nexport const value: unknown = 1;\n",
      "ts-ignore.ts",
      "typescript/ban-ts-comment",
    ],
    [
      "non-null assertion",
      "declare const maybe: string | undefined;\nexport const forced = maybe!;\n",
      "non-null.ts",
      "typescript/no-non-null-assertion",
    ],
    [
      "upcast as",
      "export const widened = \"x\" as string;\n",
      "as-upcast.ts",
      consistentTypeAssertionsRule,
    ],
    [
      "double cast",
      "export const forced = (\"s\" as unknown) as number;\n",
      "as-double.ts",
      consistentTypeAssertionsRule,
    ],
    [
      "definite-assignment field",
      "export class Holder {\n  value!: number;\n}\n",
      "definite-field.ts",
      "osloer/no-definite-assignment",
    ],
  ] as const)("rejects %s", (_label, source, fileName, ruleId) => {
    const { filePath, cleanup } = writeTempOxlintSource(source, fileName);
    try {
      assertLintReportsRule(runOxlintOnFile(filePath), ruleId);
    } finally {
      cleanup();
    }
  });
});

// Rules moved from typescript-eslint / ESLint core / eslint-plugin-unicorn to Oxlint (docs/adr/0006).
describe("gate self-tests (oxlint rules moved from ESLint)", () => {
  test.each([
    [
      "unsafe any assignment",
      "declare const raw: any;\nexport const value: number = raw;\n",
      "typescript/no-unsafe-assignment",
    ],
    ["unsafe any call", "declare const raw: any;\nexport function run(): void {\n  raw();\n}\n", "typescript/no-unsafe-call"],
    [
      "unsafe any member access",
      "declare const raw: any;\nexport function read(): unknown {\n  return raw.field;\n}\n",
      "typescript/no-unsafe-member-access",
    ],
    [
      "unsafe any return",
      "declare const raw: any;\nexport function give(): string {\n  return raw;\n}\n",
      "typescript/no-unsafe-return",
    ],
    [
      "unsafe any argument",
      "declare const raw: any;\nfunction take(n: number): number {\n  return n;\n}\nexport const out = take(raw);\n",
      "typescript/no-unsafe-argument",
    ],
    ["String#match without /g", 'export const hit = "abc".match(/b/);\n', "typescript/prefer-regexp-exec"],
    ["unused variable", "const unused = 1;\nexport const used = 2;\n", "no-unused-vars"],
    [
      "nested ternary",
      "export function pick(n: number): string {\n  return n > 1 ? \"a\" : n > 0 ? \"b\" : \"c\";\n}\n",
      "no-nested-ternary",
    ],
    [
      "negated condition",
      "export function sign(ok: boolean): number {\n  if (!ok) {\n    return 0;\n  } else {\n    return 1;\n  }\n}\n",
      "no-negated-condition",
    ],
    ["global isNaN", "export const bad = isNaN(1);\n", "unicorn/prefer-number-properties"],
    [
      "useless spread fallback",
      "declare const maybe: { a: number } | undefined;\nexport const copy = { ...(maybe || {}) };\n",
      "unicorn/no-useless-fallback-in-spread",
    ],
  ] as const)("rejects %s", (label, source, ruleId) => {
    const { filePath, cleanup } = writeTempSrcSource(source, `${label.replaceAll(/\W+/g, "-")}.ts`);
    try {
      assertLintReportsRule(runOxlintOnFile(filePath), ruleId);
    } finally {
      cleanup();
    }
  });
});

describe("gate self-tests (SonarJS lane, TypeScript 6)", () => {
  test.each([
    [
      "ignored return value (type-aware)",
      "export function bump(xs: number[]): void {\n  xs.map((v) => v + 1);\n}\n",
      "sonarjs/no-ignored-return",
    ],
    [
      "import.meta.dir in compiled binaries",
      "export const dir = import.meta.dir;\n",
      "no-restricted-syntax",
    ],
  ] as const)("rejects %s", (_label, source, ruleId) => {
    const { filePath, cleanup } = writeTempSrcSource(source, "sonarjs-canary.ts");
    try {
      assertLintReportsRule(runSonarjsOnFile(filePath), ruleId);
    } finally {
      cleanup();
    }
  });
});

describe("gate self-tests (allowed type constructs)", () => {
  test("allows as const and satisfies under the blanket assertion ban", () => {
    const { filePath, cleanup } = writeTempOxlintSource(
      'export const modes = ["a", "b"] as const;\nexport const config = { port: 1 } satisfies { port: number };\n',
      "allowed-constructs.ts",
    );
    try {
      const result = runOxlintOnFile(filePath);
      expect(result.status).toBe(0);
    } finally {
      cleanup();
    }
  });
});