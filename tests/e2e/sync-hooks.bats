#!/usr/bin/env bats

load '../test_helper'

setup() {
  setup_test_env
  mock_secrets_backend
  vakt init
}

teardown() {
  teardown_test_env
}

@test "sync writes Claude nested hooks into settings.json when policy has tools" {
  local bin_dir="$HOME/bin"
  mkdir -p "$bin_dir"
  printf '#!/bin/sh\n' > "$bin_dir/claude"
  chmod +x "$bin_dir/claude"
  export PATH="$bin_dir:$PATH"

  cat > "$AGENTS_DIR/policy.json" << 'EOF'
{
  "version": "1",
  "default": "allow",
  "registryPolicy": "allow-unverified",
  "tools": {
    "allow": ["Read"],
    "deny": ["WebSearch"]
  }
}
EOF

  run vakt sync --force
  [ "$status" -eq 0 ]

  local settings="$HOME/.claude/settings.json"
  [ -f "$settings" ]

  run bun "${BATS_TEST_DIRNAME}/assert-claude-nested-hooks.ts" "$settings"
  [ "$status" -eq 0 ]
}