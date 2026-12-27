---
adr: "0008"
title: semantic-release instead of the org's release-please
status: accepted
created: 2026-03-07
updated: 2026-12-27
changelog:
  - date: 2026-03-07
    summary: Adopted semantic-release and husky.
  - date: 2026-12-27
    summary: Recorded as an ADR.
---

# ADR 0008: semantic-release instead of the org's release-please

## Status

Accepted

## Context

Most osloer-industries repositories release with release-please and run git hooks with lefthook. vakt uses
semantic-release and husky. It adopted both in March 2026, and
[issue 141](https://github.com/osloer-industries/vakt/issues/141) later reviewed which org workflows fit this repository.

## Decision

- Keep the local `release.yml` with semantic-release. It also uploads the compiled macOS binary and opens the Homebrew
  formula pull request. The org's release-please workflow is not used.
- Keep commitlint, run by husky, because semantic-release derives versions from commit messages.

## Consequences

- Changes to the org release workflow do not reach vakt and have to be applied by hand.
- [Issue 155](https://github.com/osloer-industries/vakt/issues/155) still lists lefthook as a gap.
  Replacing husky would not affect the release decision.

## Alternatives considered

- **The org's release-please workflow:** rejected in issue 141, because vakt's release also ships compiled binaries and
  a Homebrew formula.
- **lefthook instead of husky:** not decided. No reason for choosing husky over lefthook was recorded.
