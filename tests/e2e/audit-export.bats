#!/usr/bin/env bats
# Audit export table and aggregate modes

load '../test_helper'

setup() {
  setup_test_env
  mock_secrets_backend
}

teardown() {
  teardown_test_env
}

@test "audit export defaults to tool_calls table" {
  vakt init
  run vakt audit export --limit 1
  [ "$status" -eq 0 ]
  [[ "$output" == "[]" ]] || [[ "$output" == *"server_name"* ]]
}

@test "audit export routing_events table" {
  vakt init
  run vakt audit export --table routing_events --limit 5
  [ "$status" -eq 0 ]
  [[ "$output" == "[]" ]] || [[ "$output" == *"backend"* ]]
}

@test "audit export aggregate omits session_id" {
  vakt init
  run vakt audit export --aggregate --limit 10
  [ "$status" -eq 0 ]
  [[ "$output" != *"session_id"* ]]
  [[ "$output" == *"by_policy_result"* ]]
}