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
    "allow": [{ "tool": "Read" }],
    "deny": [{ "tool": "WebSearch" }]
  }
}
EOF

  run vakt sync --force
  [ "$status" -eq 0 ]

  local settings="$HOME/.claude/settings.json"
  [ -f "$settings" ]

  run python3 - "$settings" << 'PY'
import json, sys
with open(sys.argv[1]) as f:
    doc = json.load(f)
hooks = doc.get("hooks", {}).get("UserPromptSubmit", [])
assert hooks, "missing UserPromptSubmit hooks"
handler = hooks[0]["hooks"][0]
assert handler.get("type") == "command"
assert "vakt-policy.sh" in handler.get("command", "")
PY
  [ "$status" -eq 0 ]
}