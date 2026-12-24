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

@test "plan-validate passes for plan with allowed Read tool" {
  local plan
  plan="$(mktemp)"
  printf 'Step 1: Read("README.md")\n' >"$plan"

  run vakt plan-validate "$plan"
  [ "$status" -eq 0 ]
  [[ "$output" == *"No policy violations"* ]]

  rm -f "$plan"
}

@test "plan-validate --ci fails when policy denies WebSearch" {
  cat >"$AGENTS_DIR/policy.json" <<'EOF'
{
  "version": "1",
  "default": "deny",
  "registryPolicy": "warn-unverified",
  "tools": {
    "allow": ["Read"],
    "deny": ["WebSearch"]
  }
}
EOF
  local plan
  plan="$(mktemp)"
  printf 'Step 1: WebSearch("blocked")\n' >"$plan"

  run vakt plan-validate --ci "$plan"
  [ "$status" -eq 1 ]
  [[ "$output" == *"WebSearch"* ]]

  rm -f "$plan"
}