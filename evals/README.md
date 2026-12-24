# vakt deterministic evals

Secret-free, deterministic eval harness for **MCP policy** (`PolicyEngine`) and the **model router**
(`buildSignals` + `selectBackend`). No LLM calls. The seed corpus in `policy/cases/` and
`router/cases/` is intentionally small so [#147](https://github.com/osloer-industries/vakt/issues/147)
and [#148](https://github.com/osloer-industries/vakt/issues/148) can grow it later without changing
the runner contract.

## Commands

```bash
bun run eval        # write evals/out/{results.json,evals-summary.json,evals-report.md}
bun run eval:gate   # eval + non-zero exit on floor/baseline violations
```

`evals/approved-baseline.json` is the single source of truth for per-case pass verdicts (Langfuse
experiments use the same file for regression gating). Update it locally with
`bun run evals/run.ts --write-baseline` only after human review — never in CI.

## Outputs

| File | Purpose |
| --- | --- |
| `evals/out/results.json` | Per-case verdicts and aggregate metrics |
| `evals/out/evals-summary.json` | Compact metrics (release asset + README badge) |
| `evals/out/evals-report.md` | Human-readable report (release asset) |

When `GITHUB_STEP_SUMMARY` is set, `bun run eval` appends the report table to the job summary.

## Langfuse reporting (opt-in)

Reporting to [Langfuse Cloud EU](https://cloud.langfuse.com) is **off by default**. It runs only when:

- Repository variable `LANGFUSE_EVALS_ENABLED` is `true`, **and**
- Secrets `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` are configured, **and**
- The workflow runs on a same-repository event (not a fork PR) and not from Dependabot.

Otherwise [`.github/workflows/evals-langfuse.yml`](../.github/workflows/evals-langfuse.yml) prints a
`::notice::` and exits **0** (the job is never skipped, so aggregate checks stay valid).

| Setting | Value |
| --- | --- |
| `LANGFUSE_BASE_URL` | `https://cloud.langfuse.com` (default; override via repository variable) |
| Datasets | `vakt-policy-corpus`, `vakt-router-cases` (synced on `push` to `main`) |
| Node package | `evals/langfuse/` — `npm ci --ignore-scripts`, pinned `@langfuse/*` + `tsx` |

**Budget (Hobby tier):** ~17 seed items × ~3–4 Langfuse units per item ≈ **&lt;100 units/run**.
At 50k units/month, expect on the order of **hundreds of runs/month** before throttling; restrict
Langfuse to `push: main` or label-gated runs if PR volume grows.

## Adding cases

1. Add a JSONL line under `evals/policy/cases/` or `evals/router/cases/` (see `evals/schema.ts`).
2. Add or extend a fixture under `evals/policy/policies/` or `evals/router/configs/`.
3. Run `bun run eval:gate` locally.
4. If the new case should be baselined, update `evals/approved-baseline.json` in the same PR
   (owner review when CODEOWNERS is wired in #147).

**Classes:** `known_bad` / `must_never` are zero-tolerance. `known_good` failures count toward
`false_deny_rate`. `trust_boundary` documents deliberate allow behaviour (ADR 0003).
