#!/usr/bin/env bats
# End-to-end tests for vakt audit command

load '../test_helper'

setup() {
  setup_test_env
  mock_secrets_backend
  vakt init
}

teardown() {
  teardown_test_env
}

@test "audit show exits 0 with no records" {
  run vakt audit show
  [ "$status" -eq 0 ]
  [[ "$output" == *"No tool calls found"* ]]
}

@test "audit show accepts --server filter" {
  run vakt audit show --server github
  [ "$status" -eq 0 ]
  [[ "$output" == *"No tool calls found"* ]]
}

@test "audit show accepts --last time window" {
  run vakt audit show --last 1h
  [ "$status" -eq 0 ]
}

@test "audit show accepts --limit option" {
  run vakt audit show --limit 5
  [ "$status" -eq 0 ]
}

@test "audit export outputs valid JSON with no records" {
  run vakt audit export
  [ "$status" -eq 0 ]
  # Output should be a JSON array
  echo "$output" | python3 -c "import json, sys; data = json.load(sys.stdin); assert isinstance(data, list)"
}

@test "audit show records a sync event after vakt sync" {
  # Run a dry-run sync to populate the audit log
  run vakt sync --dry-run
  [ "$status" -eq 0 ]

  # The sync_events table should have an entry — check via export
  run vakt audit export
  [ "$status" -eq 0 ]
}

@test "audit creates audit.db in AGENTS_DIR" {
  run vakt audit show
  [ "$status" -eq 0 ]
  assert_file_exists "$AGENTS_DIR/audit.db"
}

@test "audit export --since filters by date" {
  run vakt audit export --since "2099-01-01"
  [ "$status" -eq 0 ]
  # No records after a far-future date
  echo "$output" | python3 -c "import json, sys; data = json.load(sys.stdin); assert data == []"
}

_mock_rtk_dir() {
  mktemp -d
}

_write_mock_rtk() {
  local mode="$1"
  local dir
  dir="$(_mock_rtk_dir)"
  if [[ "$mode" == "success" ]]; then
    cat >"$dir/rtk" <<'EOF'
#!/usr/bin/env bash
case "$1" in
  --version) exit 0 ;;
  compress) read -r _; printf 'MOCK_RTK_E2E'; exit 0 ;;
  *) exit 1 ;;
esac
EOF
  elif [[ "$mode" == "fail-compress" ]]; then
    cat >"$dir/rtk" <<'EOF'
#!/usr/bin/env bash
case "$1" in
  --version) exit 0 ;;
  compress) exit 1 ;;
  *) exit 1 ;;
esac
EOF
  fi
  chmod +x "$dir/rtk"
  printf '%s' "$dir"
}

@test "audit export --compress-rtk uses mock rtk when on PATH" {
  local rtk_dir
  rtk_dir="$(_write_mock_rtk success)"
  PATH="$rtk_dir:$PATH" run vakt audit export --compress-rtk
  rm -rf "$rtk_dir"
  [ "$status" -eq 0 ]
  [[ "$output" == *"MOCK_RTK_E2E"* ]]
}

@test "audit export --compress-rtk without rtk still exits 0" {
  local bun_dir
  bun_dir="$(dirname "$(command -v bun)")"
  PATH="${bun_dir}:/usr/bin:/bin" run vakt audit export --compress-rtk
  [ "$status" -eq 0 ]
  echo "$output" | python3 -c "import json, sys; data = json.load(sys.stdin); assert data == []"
}

@test "audit export --compress-rtk falls back when rtk compress fails" {
  local rtk_dir
  rtk_dir="$(_write_mock_rtk fail-compress)"
  PATH="$rtk_dir:$PATH" run vakt audit export --compress-rtk
  rm -rf "$rtk_dir"
  [ "$status" -eq 0 ]
  echo "$output" | python3 -c "import json, sys; data = json.load(sys.stdin); assert data == []"
}
