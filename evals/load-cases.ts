import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EvalCaseSchema, type EvalCase } from "./schema.ts";

const EVALS_ROOT = join(import.meta.dir);

export function loadJsonlCases(relativeDir: string): EvalCase[] {
  const dir = join(EVALS_ROOT, relativeDir);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".jsonl"))
    .sort((a, b) => a.localeCompare(b));
  const cases: EvalCase[] = [];
  for (const file of files) {
    const lines = readFileSync(join(dir, file), "utf-8").split("\n");
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]?.trim();
      if (!line) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch (e) {
        throw new Error(`${relativeDir}/${file}:${i + 1}: invalid JSON: ${String(e)}`);
      }
      const result = EvalCaseSchema.safeParse(parsed);
      if (!result.success) {
        throw new Error(
          `${relativeDir}/${file}:${i + 1}: ${result.error.issues.map((x) => x.message).join("; ")}`,
        );
      }
      cases.push(result.data);
    }
  }
  return cases;
}

export function loadAllCases(suite: "policy" | "router" | "all"): EvalCase[] {
  const policy = suite === "router" ? [] : loadJsonlCases("policy/cases");
  const router = suite === "policy" ? [] : loadJsonlCases("router/cases");
  return [...policy, ...router];
}

export function assertUniqueIds(cases: EvalCase[]): void {
  const seen = new Set<string>();
  for (const c of cases) {
    if (seen.has(c.id)) {
      throw new Error(`Duplicate eval case id: ${c.id}`);
    }
    seen.add(c.id);
  }
}