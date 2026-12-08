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

@test "doctor exits 0 with no findings in empty workspace" {
  local bin_dir="$HOME/bin"
  mkdir -p "$bin_dir"
  printf '#!/bin/sh\necho "2.1.300"\n' > "$bin_dir/claude"
  chmod +x "$bin_dir/claude"
  export PATH="$bin_dir:$PATH"

  run vakt doctor
  [ "$status" -eq 0 ]
  [[ "$output" == *"No AGENTS.md issues"* ]]
}

@test "doctor warns on CLAUDE.md suppressor" {
  local repo
  repo="$(mktemp -d)"
  echo "# AGENTS" > "$repo/AGENTS.md"
  echo "# CLAUDE" > "$repo/CLAUDE.md"

  run vakt doctor "$repo"
  [ "$status" -eq 0 ]
  [[ "$output" == *"CLAUDE.md"* ]]

  rm -rf "$repo"
}