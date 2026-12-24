import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSignals, selectBackend } from "../../src/lib/router.ts";
import { RouterConfigSchema, type RouterCase, type CaseVerdictSchema } from "../schema.ts";
import type { z } from "zod";

const CONFIGS_DIR = join(import.meta.dir, "configs");

function loadRouterConfig(name: string) {
  const raw: unknown = JSON.parse(readFileSync(join(CONFIGS_DIR, `${name}.json`), "utf-8"));
  return RouterConfigSchema.parse(raw);
}

export function runRouterCase(caseRow: RouterCase): z.infer<typeof CaseVerdictSchema> {
  const config = loadRouterConfig(caseRow.config);
  const signals = buildSignals(caseRow.input.body);
  const result = selectBackend(config, signals);
  const actual = {
    backend: result.backend,
    matchedRule: result.matchedRule,
    signals,
  };

  let pass = result.backend === caseRow.expected.backend;
  if (pass && caseRow.expected.matchedRule !== undefined) {
    pass = result.matchedRule === caseRow.expected.matchedRule;
  }

  if (caseRow.class === "must_never" && caseRow.expected.backend === null) {
    pass = result.backend === null;
  }

  return {
    id: caseRow.id,
    suite: "router",
    category: caseRow.category,
    class: caseRow.class,
    pass,
    expected: caseRow.expected,
    actual,
    ...(pass ? {} : { message: `routed to ${result.backend ?? "none"} (rule ${result.matchedRule ?? "n/a"})` }),
  };
}