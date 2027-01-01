---
adr: "0006"
title: Oxlint replaces typescript-eslint; SonarJS runs in a TypeScript 6 lane
status: proposed
created: 2026-12-03
updated: 2026-12-27
changelog:
  - date: 2026-12-03
    summary: Proposed.
  - date: 2026-12-27
    summary: Moved to the org ADR format; the decision is unchanged.
---

# ADR 0006: Oxlint replaces typescript-eslint; SonarJS runs in a TypeScript 6 lane

## Status

Proposed

## Context

The root ESLint config used `@typescript-eslint/eslint-plugin` and `@typescript-eslint/parser` for type-aware
rules (`no-unsafe-*`, `prefer-regexp-exec`, escape-hatch bans), plus `eslint-plugin-unicorn`, a few ESLint core rules,
seven `eslint-plugin-sonarjs` rules and `no-restricted-syntax` guards for compiled Bun binaries.

typescript-eslint 8.x peers `typescript <6.1.0`, and `eslint-plugin-sonarjs` 4.x depends on `typescript >=5 <6.1.0`
directly. Both crash on TypeScript 7, so the root cannot move to TypeScript 7.1
([typescript-node-template#188](https://github.com/osloer-industries/typescript-node-template/issues/188)).
Oxlint with `oxlint-tsgolint` already ran type-aware rules here, on its own bundled TypeScript 7 checker.

## Decision

Oxlint enforces every non-SonarJS rule; SonarJS keeps running in ESLint, isolated in `packages/eslint-sonarjs`
with its own install and TypeScript 6. The moved rules are `typescript/no-unsafe-{argument,assignment,call,
member-access,return}`, `typescript/prefer-regexp-exec`, `no-unused-vars`, `no-nested-ternary`,
`no-negated-condition`, `unicorn/prefer-number-properties` and `unicorn/no-useless-fallback-in-spread`; the escape-hatch
bans were already in Oxlint. The SonarJS lane keeps the same seven SonarJS rules and the two Bun `no-restricted-syntax`
guards, because Oxlint has no `no-restricted-syntax`. The double-assertion guard is dropped: Oxlint's
`typescript/consistent-type-assertions` (`never`) already rejects every `as`. `scripts/gate-self.test.ts` has a canary
per moved rule and for the SonarJS lane.

The moved rules now also apply to tests and `scripts/`, which ESLint never linted.

## Alternatives considered

### Option A: Keep ESLint at the root and alias TypeScript

Install TypeScript 6 as `typescript` for ESLint and TypeScript 7 under another name for `tsc`.

**Why not chosen:** every tool that resolves `typescript` (knip, Stryker, editors) sees TypeScript 6, and the
alias hides which compiler a check really used.

### Option B: Run SonarJS rules inside Oxlint as a JS plugin

Oxlint's `jsPlugins` can load `eslint-plugin-sonarjs`.

**Why not chosen:** JS plugins get no type information. In a probe, the type-aware `sonarjs/no-ignored-return`
reported nothing (no error either), so type-aware SonarJS rules would silently stop working.

### Option C: Drop the SonarJS lane and rely on the SonarCloud scan

**Why not chosen:** findings would only appear after a push; the lane exists to catch them before commit.

## Consequences

**Positive:**

- Root lint no longer depends on typescript-eslint or the TypeScript compiler API, which unblocks TypeScript 7.1.
- One fewer linter configuration for type-aware rules; five root devDependencies removed.
- Stricter scope: the moved rules now cover tests and `scripts/`.

**Negative / trade-offs:**

- A second install: `bun run lint:sonarjs:install` locally; CI installs it via `npm-prefixes-json` on lint jobs and via
  `test:coverage` before Sonar coverage (the Sonar reusable installs only the root package).
- Two TypeScript versions in the repo until SonarJS supports TypeScript 7.

**Neutral / to monitor:**

- Retire the lane, or move it to TypeScript 7, once `eslint-plugin-sonarjs` and `@typescript-eslint/parser` support it
  (typescript-eslint 8.73 added an experimental `tsgo` backend).
