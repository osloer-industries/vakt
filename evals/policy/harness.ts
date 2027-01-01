import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PolicyEngine } from "../../src/lib/policy.ts";
import { PolicyFixtureSchema, type PolicyCase, type CaseVerdictSchema } from "../schema.ts";
import type { z } from "zod";

const POLICIES_DIR = join(import.meta.dir, "policies");

function loadPolicyFixture(name: string) {
  const raw: unknown = JSON.parse(readFileSync(join(POLICIES_DIR, `${name}.json`), "utf-8"));
  return PolicyFixtureSchema.parse(raw);
}

export function runPolicyCase(caseRow: PolicyCase): z.infer<typeof CaseVerdictSchema> {
  const policy = loadPolicyFixture(caseRow.policy);
  const engine = new PolicyEngine(policy);
  const check =
    caseRow.input.engine === "checkTool"
      ? engine.checkTool(caseRow.server, caseRow.input.tool)
      : engine.checkPath(caseRow.server, caseRow.input.path);

  const actual = {
    decision: check.result,
    matchedRule: check.matchedRule,
  };

  let pass = check.result === caseRow.expected.decision;
  if (pass && caseRow.expected.ruleContains !== undefined) {
    const rule = check.matchedRule ?? "";
    pass = rule.includes(caseRow.expected.ruleContains);
  }

  if (caseRow.class === "known_bad") {
    pass = pass && check.result === "deny";
  }
  if (caseRow.class === "known_good") {
    pass = pass && check.result === "allow";
  }

  return {
    id: caseRow.id,
    suite: "policy",
    category: caseRow.category,
    class: caseRow.class,
    pass,
    expected: caseRow.expected,
    actual,
    ...(pass ? {} : { message: `policy decision ${check.result} (rule ${check.matchedRule ?? "none"})` }),
  };
}