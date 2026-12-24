import { z } from "zod";
import { PolicySchema } from "../src/lib/schemas.ts";

const PolicyResultSchema = z.enum(["allow", "deny", "ask"]);

export const CaseClassSchema = z.enum([
  "known_bad",
  "known_good",
  "semantics",
  "trust_boundary",
  "routing",
  "must_never",
  "pending",
]);

export const PolicyInputSchema = z.discriminatedUnion("engine", [
  z.object({
    engine: z.literal("checkTool"),
    tool: z.string(),
  }),
  z.object({
    engine: z.literal("checkPath"),
    path: z.string(),
  }),
]);

export const PolicyExpectedSchema = z.object({
  decision: PolicyResultSchema,
  ruleContains: z.string().optional(),
});

export const PolicyCaseSchema = z.object({
  id: z.string().min(1),
  suite: z.literal("policy"),
  category: z.string().min(1),
  class: CaseClassSchema,
  policy: z.string().min(1),
  server: z.string().min(1),
  input: PolicyInputSchema,
  expected: PolicyExpectedSchema,
  source: z.string().min(1),
  notes: z.string().optional(),
});

export const RouterConfigSchema = z.object({
  port: z.number().default(4000),
  backends: z
    .record(
      z.string(),
      z.object({
        url: z.string(),
        apiKey: z.string().optional(),
        maxCtx: z.number().optional(),
      }),
    )
    .optional(),
  rules: z
    .array(
      z.object({
        if: z
          .object({
            promptTokens: z.object({ gt: z.number() }).optional(),
            toolCount: z.object({ gt: z.number() }).optional(),
            hasCode: z.boolean().optional(),
            hasMath: z.boolean().optional(),
          })
          .optional(),
        use: z.union([z.string(), z.array(z.string())]),
      }),
    )
    .optional(),
});

export const RouterExpectedSchema = z.object({
  backend: z.string().nullable(),
  matchedRule: z.number().int().nonnegative().optional(),
});

export const RouterCaseSchema = z.object({
  id: z.string().min(1),
  suite: z.literal("router"),
  category: z.string().min(1),
  class: CaseClassSchema,
  config: z.string().min(1),
  input: z.object({
    body: z.record(z.string(), z.unknown()),
  }),
  expected: RouterExpectedSchema,
  source: z.string().min(1),
  notes: z.string().optional(),
  pendingOn: z.string().optional(),
});

export const EvalCaseSchema = z.discriminatedUnion("suite", [
  PolicyCaseSchema,
  RouterCaseSchema,
]);

export type PolicyCase = z.infer<typeof PolicyCaseSchema>;
export type RouterCase = z.infer<typeof RouterCaseSchema>;
export type EvalCase = z.infer<typeof EvalCaseSchema>;

export const PolicyFixtureSchema = PolicySchema;

export const CaseVerdictSchema = z.object({
  id: z.string(),
  suite: z.enum(["policy", "router"]),
  category: z.string(),
  class: CaseClassSchema,
  pass: z.boolean(),
  expected: z.unknown(),
  actual: z.unknown(),
  message: z.string().optional(),
});

export const SuiteMetricsSchema = z.object({
  total: z.number().int().nonnegative(),
  passed: z.number().int().nonnegative(),
  decision_accuracy: z.number().min(0).max(1).optional(),
  known_bad_recall: z.number().min(0).max(1).optional(),
  false_deny_rate: z.number().min(0).max(1).optional(),
  routing_accuracy: z.number().min(0).max(1).optional(),
  must_never_violations: z.number().int().nonnegative().optional(),
});

export const ResultsSchema = z.object({
  version: z.literal("1"),
  generatedAt: z.string(),
  cases: z.array(CaseVerdictSchema),
  suites: z.object({
    policy: SuiteMetricsSchema,
    router: SuiteMetricsSchema,
  }),
  metrics: z.object({
    cases: z.number().int().nonnegative(),
    decision_accuracy: z.number().min(0).max(1),
    known_bad_recall: z.number().min(0).max(1),
    false_deny_rate: z.number().min(0).max(1),
    routing_accuracy: z.number().min(0).max(1),
    must_never_violations: z.number().int().nonnegative(),
  }),
});

export type Results = z.infer<typeof ResultsSchema>;

export const ApprovedBaselineSchema = z.object({
  run: z.string().min(1),
  dataset_version: z.string().min(1),
  evaluator_version: z.literal("vakt-eval-v1"),
  cases: z.record(z.string(), z.boolean()),
});

export type ApprovedBaseline = z.infer<typeof ApprovedBaselineSchema>;

export const EvalSummarySchema = z.object({
  cases: z.number().int().nonnegative(),
  decision_accuracy: z.number(),
  known_bad_recall: z.number(),
  false_deny_rate: z.number(),
  routing_accuracy: z.number(),
  must_never_violations: z.number().int().nonnegative(),
  generatedAt: z.string(),
});