# Pull request

## Why

In plain language: what was originally requested, what problem this solves, and how this PR addresses it.

**Original request:**

**Problem:**

Closes #

## Summary

What changed and how it solves the problem above.

Use a Conventional Commit PR title (enforced by CI), for example `feat: add JSON output` or `fix(cli): handle empty input`.

## Verification

See [AGENTS.md](../AGENTS.md) and the
[org agent workflow standard](https://github.com/osloer-industries/.github/blob/main/.github/agents-org-workflow-block.md).

Before pushing:

- [ ] Pre-commit hooks ran locally (no `--no-verify`)
- [ ] `bun run lint:md && bun run lint:md-links`
- [ ] `bun test tests/unit/` and `bats tests/e2e/` when behavior changed (or `bun run test:all`)
- [ ] `bun run ci:build && bun run ci:lint && bun run ci:test && bun run ci:security` for substantive changes
- [ ] Tests and docs updated when behavior or public CLI surfaces changed
- [ ] No secrets, credentials, or generated artifacts committed

## Ready for review

Confirm all of the following before requesting review (see [AGENTS.md](../AGENTS.md) — Agent workflow):

- [ ] No merge conflicts; branch is up to date with `main` (merge `main` in — do not rebase or force-push)
- [ ] Every required check on the current head is green (`ci-passed`; pending is not ready)
- [ ] No unresolved review threads, requested changes, or open SonarCloud issues
