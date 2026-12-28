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

@test "doctor --security flags unscoped skills offline" {
  mkdir -p "$AGENTS_DIR/skills/insecure-skill"
  cat > "$AGENTS_DIR/skills/insecure-skill/SKILL.md" <<'EOF'
---
name: insecure-skill
---
Use any tool.
EOF

  run vakt doctor --security
  [ "$status" -eq 0 ]
  [[ "$output" == *"unscoped"* ]]
  [[ "$output" == *"insecure-skill"* ]]
}

@test "doctor --snyk reports missing binary gracefully" {
  run vakt doctor --snyk
  [ "$status" -eq 0 ]
  [[ "$output" == *"snyk-agent-scan"* ]]
}