#!/usr/bin/env bash
# vakt CLI — exec bun run src/index.ts. Notable commands:
#   vakt audit export [--since <iso>] [--limit <n>] [--compress-rtk]
BUN=$(command -v bun 2>/dev/null || echo "${HOME}/.bun/bin/bun")
# Use the real user's bun if HOME has been sandboxed
if [[ ! -x "$BUN" ]]; then
  BUN=$(find /Users -maxdepth 5 -path '*/.bun/bin/bun' -type f 2>/dev/null | head -1)
fi
exec "$BUN" run "$(dirname "$(realpath "$0")")/index.ts" "$@"
