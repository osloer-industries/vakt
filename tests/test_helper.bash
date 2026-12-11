#!/usr/bin/env bash

TEST_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$TEST_DIR/.." && pwd)"
VAKT="${PROJECT_ROOT}/src/vakt.sh"

setup_test_env() {
  # Full HOME sandbox — no real ~/.claude, ~/.cursor, etc. can leak in
  SANDBOX_HOME="$(mktemp -d)"
  export SANDBOX_HOME
  # Preserve cluster access for Kata e2e: kubectl reads KUBECONFIG, not vakt config.
  if [[ -z "${KUBECONFIG:-}" && -f "${HOME}/.kube/config" ]]; then
    export KUBECONFIG="${HOME}/.kube/config"
  fi
  export HOME="$SANDBOX_HOME"
  export AGENTS_DIR="$SANDBOX_HOME/.agents"
  export AGENTS_SECRETS_BACKEND="env"  # never trigger macOS keychain dialogs in tests
  # Let path-boundary checks accept mktemp dirs outside $HOME (see userPathRoots).
  export VAKT_TEST_MODE=1
  local _vakt_extra="/tmp"
  [[ -n "${TMPDIR:-}" ]] && _vakt_extra="${_vakt_extra}:${TMPDIR}"
  _vakt_extra="${_vakt_extra}:${SANDBOX_HOME}"
  export VAKT_EXTRA_PATH_ROOTS="$_vakt_extra"
}

teardown_test_env() {
  if [[ -n "${SANDBOX_HOME:-}" && -d "$SANDBOX_HOME" ]]; then
    rm -rf "$SANDBOX_HOME" 2>/dev/null || true
  fi
}

vakt() {
  "$VAKT" "$@"
}

assert_file_exists() {
  local file="$1"
  if [[ ! -f "$file" ]]; then
    echo "Expected file to exist: $file" >&2
    return 1
  fi
}

assert_dir_exists() {
  local dir="$1"
  if [[ ! -d "$dir" ]]; then
    echo "Expected directory to exist: $dir" >&2
    return 1
  fi
}

assert_file_contains() {
  local file="$1"
  local string="$2"
  if ! grep -q "$string" "$file"; then
    echo "Expected file $file to contain: $string" >&2
    return 1
  fi
}

assert_json_key_exists() {
  local file="$1"
  local key="$2"
  if ! python3 -c "import json, sys; json.load(open('$file'))['$key']" 2>/dev/null; then
    echo "Expected JSON key '$key' in $file" >&2
    return 1
  fi
}

assert_json_equals() {
  local file="$1"
  local key="$2"
  local expected="$3"
  local actual
  actual=$(python3 -c "import json; print(json.load(open('$file'))$key)")
  if [[ "$actual" != "$expected" ]]; then
    echo "Expected $key = '$expected', got '$actual'" >&2
    return 1
  fi
}

create_test_skill() {
  local skill_dir="$1"
  local skill_name="${2:-test-skill}"
  
  mkdir -p "$skill_dir"
  cat > "$skill_dir/SKILL.md" << EOF
---
name: $skill_name
description: A test skill
---

# $skill_name

Test skill for e2e testing.
EOF
}

mock_secrets_backend() {
  export AGENTS_SECRETS_BACKEND="env"
}

set_test_secret() {
  local key="$1"
  local value="$2"
  echo "${key}=${value}" >> "$AGENTS_DIR/secrets.env"
}

skip_if_missing() {
  local cmd="$1"
  if ! command -v "$cmd" &>/dev/null; then
    skip "$cmd not installed"
  fi

  if [[ "$cmd" == "docker" ]] && ! timeout 5 docker info &>/dev/null; then
    skip "docker daemon not running or not responsive"
  fi
}

docker_with_timeout() {
  timeout 10 docker "$@"
}

wait_for_file() {
  local file="$1"
  local timeout="${2:-5}"
  local count=0
  
  while [[ ! -f "$file" && $count -lt $timeout ]]; do
    sleep 1
    ((count++))
  done
  
  if [[ ! -f "$file" ]]; then
    echo "Timeout waiting for file: $file" >&2
    return 1
  fi
}

skip_if_agent_command_not_implemented() {
  skip "vakt agent command not yet implemented — see issue #62"
}

skip_unless_coder_agent_e2e() {
  if [[ -z "${CODER_URL:-}" ]] || [[ -z "${CODER_TOKEN:-}" ]]; then
    skip "CODER_URL / CODER_TOKEN not set"
  fi
  skip_if_agent_command_not_implemented
}

skip_unless_daytona_agent_e2e() {
  if [[ -z "${DAYTONA_API_URL:-}" ]] || [[ -z "${DAYTONA_API_KEY:-}" ]]; then
    skip "DAYTONA_API_URL / DAYTONA_API_KEY not set"
  fi
  skip_if_agent_command_not_implemented
}

install_fake_cursor_cli() {
  local bin_dir="$HOME/bin"
  mkdir -p "$bin_dir"
  printf '#!/bin/sh\n' > "$bin_dir/cursor"
  chmod +x "$bin_dir/cursor"
  export PATH="$bin_dir:$PATH"
  mkdir -p "$(dirname "$HOME/.cursor/mcp.json")"
}

push_skill_upstream_change() {
  local upstream="$1"
  local commit_msg="${2:-upstream update}"
  local upstream_clone
  upstream_clone="$(mktemp -d)"
  git -c init.defaultBranch=main clone "$upstream" "$upstream_clone"
  git -C "$upstream_clone" config user.email "test@test.com"
  git -C "$upstream_clone" config user.name "Test"
  echo "upstream change" >> "$upstream_clone/SKILL.md"
  git -C "$upstream_clone" add SKILL.md
  git -C "$upstream_clone" commit -m "$commit_msg"
  git -C "$upstream_clone" push origin main
  rm -rf "$upstream_clone"
}

skip_unless_kata_runtime_class() {
  skip_if_missing kubectl
  run kubectl get runtimeclass kata-qemu 2>/dev/null
  if [[ "$status" -ne 0 ]]; then
    skip "kata-qemu RuntimeClass not found"
  fi
}

configure_gvisor_docker_runtime() {
  vakt config set runtime.gvisor.backend docker
  vakt config set runtime.gvisor.runtime_class runsc
}

write_model_router_config() {
  local rules_json="$1"
  cat > "$AGENTS_DIR/config.json" << EOF
{
  "modelRouter": {
    "port": 4000,
    "backends": {
      "local": { "url": "http://localhost:8000" },
      "remote": { "url": "https://api.example.com" }
    },
    "rules": ${rules_json}
  }
}
EOF
}

mock_provider_config() {
  local provider="$1"
  local config_dir
  
  case "$provider" in
    opencode)
      config_dir="$HOME/.config/opencode"
      ;;
    claude)
      config_dir="$HOME"
      ;;
    gemini)
      config_dir="$HOME/.gemini"
      ;;
    codex)
      config_dir="$HOME/.codex"
      ;;
    cursor)
      config_dir="$HOME/.cursor"
      ;;
    windsurf)
      config_dir="$HOME/.codeium/windsurf"
      ;;
    *)
      echo "Unknown provider: $provider" >&2
      return 1
      ;;
  esac
  
  mkdir -p "$config_dir"
  echo "$config_dir"
}
