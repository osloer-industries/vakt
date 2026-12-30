---
status: proposed
date: 2026-12-30
---

# 0007 — Pin exact dependency versions in package.json

## Context

Root and workspace `package.json` files mixed exact pins with caret ranges (`^`). Ranges admit any compatible release
at install time, so two machines with the same commit can resolve different transitive trees unless the lockfile is
honoured everywhere. Thomas asked on 2026-12-30 to prefer exact versions so manifests state what the project intends to
run and drift is visible in review rather than at runtime.

Bun already records the resolved graph in `bun.lock`. CI and Docker paths use `bun install --frozen-lockfile`, but
manifest ranges still allow silent widening when someone runs a non-frozen install or edits deps without updating the
lockfile.

## Decision

Pin every direct dependency and devDependency to the exact version `bun.lock` resolves today. Set `[install] exact = true`
in `bunfig.toml` so future `bun add` writes exact specifiers. Keep Dependabot’s 7-day cooldown and grouped weekly Bun PRs
as the supported upgrade path; merging those PRs updates both `package.json` and `bun.lock` together.

Add `scripts/check-exact-deps.ts` to CI lint so new range specifiers or unfrozen `bun install` in workflow and Docker
paths fail the build.

## Alternatives Considered

### Option A: Rely on the lockfile only

Keep caret ranges in `package.json` and depend on `--frozen-lockfile` in CI.

**Why not chosen:** ranges hide the intended direct version in review and allow local installs to move ahead of what
maintainers thought they pinned.

### Option B: Drop the lockfile and commit only exact manifests

Remove `bun.lock` and treat exact `package.json` as the sole source of truth.

**Why not chosen:** Bun’s lockfile still records the full transitive graph and gives reproducible installs; freezing it
in CI catches lock/manifest skew.

## Consequences

**Positive:**

- Direct dependency versions are explicit in diffs.
- `bunfig.toml` makes the default match team preference.
- Automated check blocks regressions to ranges or unfrozen install in CI paths.

**Negative / trade-offs:**

- Every direct bump requires editing `package.json` (usually via Dependabot), not a casual `bun update` within a range.
- Manifest and lockfile workspace metadata must stay aligned when pins change.

**Neutral / to monitor:**

- Org reusable workflows (`node-npm-quality.yml`) already install with `--frozen-lockfile` for Bun; no new CI jobs added.
