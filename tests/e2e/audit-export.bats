#!/usr/bin/env bats
# Audit export table and aggregate modes

load '../test_helper'

setup() {
  setup_test_env
  mock_secrets_backend
}

@test "audit export defaults to tool_calls table" {
  run vakt audit export --limit 1
  assert_success
  [[ "$output" == "[]" ]] || [[ "$output" == *"server_name"* ]]
}

@test "audit export routing_events table" {
  run vakt audit export --table routing_events --limit 5
  assert_success
  [[ "$output" == "[]" ]] || [[ "$output" == *"backend"* ]]
}

@test "audit export aggregate omits session_id" {
  run vakt audit export --aggregate --limit 10
  assert_success
  [[ "$output" != *"session_id"* ]]
  [[ "$output" == *"by_policy_result"* ]]
}