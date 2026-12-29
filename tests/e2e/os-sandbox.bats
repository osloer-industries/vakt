#!/usr/bin/env bash
# OS-level stdio MCP sandbox — e2e configuration and live enforcement hooks

load '../test_helper'

setup() {
  setup_test_env
  mock_secrets_backend
  vakt init
  vakt add-server sandbox-echo /bin/cat --global
}

teardown() {
  teardown_test_env
}

@test "runtime set accepts os-sandbox backend" {
  run vakt runtime set sandbox-echo os-sandbox
  [ "$status" -eq 0 ]

  run vakt runtime list
  [ "$status" -eq 0 ]
  [[ "$output" == *"os-sandbox"* ]]
}

@test "policy sandbox schema parses in policy.json" {
  cat > "$AGENTS_DIR/policy.json" << 'EOF'
{
  "version": "1",
  "default": "allow",
  "sandboxDefaults": {
    "network": { "allow": [] }
  },
  "servers": {
    "sandbox-echo": {
      "sandbox": {
        "read": { "deny": ["/etc/shadow"] },
        "write": { "allow": ["{{workspace}}/**"] },
        "network": { "allow": ["domain:registry.npmjs.org"] }
      }
    }
  }
}
EOF
  run vakt sync --dry-run --force
  [ "$status" -eq 0 ]
}

@test "outbound address SSRF regression (unit suite)" {
  run bun test src/lib/os-sandbox/address-check.test.ts src/lib/os-sandbox/network-proxy-ssrf.test.ts
  [ "$status" -eq 0 ]
}

@test "live os-sandbox enforcement (unit suite)" {
  if [[ "$(uname -s)" == "Linux" ]]; then
    skip_if_missing bwrap
  elif [[ "$(uname -s)" == "Darwin" ]]; then
    skip_if_missing sandbox-exec
  else
    skip "os-sandbox live tests require Linux or macOS"
  fi

  run bun test tests/unit/os-sandbox-live.test.ts
  [ "$status" -eq 0 ]
}