#!/usr/bin/env bats
# Live sandbox conformance — Docker backend (docs/sandbox/conformance-contract.md)
# Runs on the CI host in job docker-e2e (requires Docker daemon + bun on PATH).

bats_require_minimum_version 1.5.0

load '../test_helper'
load '../sandbox-conformance/conformance_helper'

setup_file() {
  if ! command -v docker &>/dev/null; then
    skip "docker CLI not installed"
  fi
  if ! timeout 10 docker info &>/dev/null; then
    skip "docker daemon not available"
  fi
}

setup() {
  setup_test_env
  mock_secrets_backend
  vakt init
}

teardown() {
  if [[ -n "${SANDBOX_CONF_SESSION_ID:-}" ]]; then
    vakt agent destroy "$SANDBOX_CONF_SESSION_ID" 2>/dev/null || true
  fi
  teardown_test_env
}

sandbox_conf_session_container_id() {
  local session_id="$1"
  vakt agent status "$session_id" | awk '$1 == "container" { print $2; exit }'
}

# Runs command in sandbox; returns 0 on exec success (exit 0 inside container).
sandbox_conf_exec() {
  local cmd="$1"
  local out status
  out="$(vakt agent exec "$SANDBOX_CONF_SESSION_ID" "$cmd" 2>&1)" || status=$?
  status=${status:-0}
  printf '%s' "$out"
  return "$status"
}

@test "SC-HOST: hardened HostConfig flags on live Docker container" {
  SANDBOX_CONF_SESSION_ID="$(vakt agent start --provider docker --format id)"
  local container_id
  container_id="$(sandbox_conf_session_container_id "$SANDBOX_CONF_SESSION_ID")"
  [ -n "$container_id" ]

  local host_json
  host_json="$(conformance_inspect_host_config "$container_id")"
  conformance_assert_hostconfig_contract "$host_json" ""
  conformance_assert_config_user_non_root "$container_id"
}

@test "SC-HOST-04: non-root uid inside container" {
  SANDBOX_CONF_SESSION_ID="$(vakt agent start --provider docker --format id)"
  conformance_assert_non_root_exec
}

@test "SC-FS-01: writes outside workspace and tmp denied" {
  SANDBOX_CONF_SESSION_ID="$(vakt agent start --provider docker --format id)"
  conformance_assert_rootfs_write_denied
}

@test "SC-HOST-08: egress denied with default network=none" {
  SANDBOX_CONF_SESSION_ID="$(vakt agent start --provider docker --format id)"
  conformance_assert_egress_denied
}

@test "SC-PRIV-01: privilege escalation attempts denied" {
  SANDBOX_CONF_SESSION_ID="$(vakt agent start --provider docker --format id)"
  conformance_assert_privilege_escalation_denied
}

@test "SC-HOST-07 / SC-FS-02: read-only workspace bind mount" {
  local repo
  repo="$(mktemp -d)"
  SANDBOX_CONF_REPO="$repo"

  vakt config set runtime.docker.workspaceReadOnly true
  SANDBOX_CONF_SESSION_ID="$(vakt agent start --provider docker --repo "$repo" --format id)"

  local container_id host_json
  container_id="$(sandbox_conf_session_container_id "$SANDBOX_CONF_SESSION_ID")"
  host_json="$(conformance_inspect_host_config "$container_id")"
  conformance_assert_hostconfig_contract "$host_json" "ro"
  conformance_assert_workspace_ro_write_denied

  rm -rf "$repo"
}