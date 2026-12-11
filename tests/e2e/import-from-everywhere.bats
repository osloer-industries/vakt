#!/usr/bin/env bats
# End-to-end tests for vakt import-from-everywhere command

load '../test_helper'

setup() {
  setup_test_env
  mock_secrets_backend
  vakt init
}

teardown() {
  teardown_test_env
}

# ── MCP server import ────────────────────────────────────────────────────────

@test "import-from-everywhere exits 0 with no providers present" {
  run vakt import-from-everywhere

  [ "$status" -eq 0 ]
}

@test "import-from-everywhere reports nothing new when no providers present" {
  run vakt import-from-everywhere

  [ "$status" -eq 0 ]
  [[ "$output" == *"nothing new to import"* ]]
}

@test "import-from-everywhere imports MCP servers from cursor config" {
  local cursor_dir
  cursor_dir="$(mock_provider_config cursor)"

  cat > "$cursor_dir/mcp.json" << 'JSON'
{
  "mcpServers": {
    "browser-tools": {
      "command": "npx",
      "args": ["-y", "@agentdeskai/browser-tools-mcp"]
    }
  }
}
JSON

  run vakt import-from-everywhere

  [ "$status" -eq 0 ]
  [[ "$output" == *"browser-tools"* ]]
  assert_json_key_exists "$AGENTS_DIR/mcp-config.json" "browser-tools"
}

@test "import-from-everywhere imports HTTP MCP servers from claude config" {
  cat > "$HOME/.claude.json" << 'JSON'
{
  "mcpServers": {
    "my-http-server": {
      "type": "http",
      "url": "https://example.com/mcp"
    }
  }
}
JSON

  run vakt import-from-everywhere

  [ "$status" -eq 0 ]
  [[ "$output" == *"my-http-server"* ]]
  assert_json_key_exists "$AGENTS_DIR/mcp-config.json" "my-http-server"
}

@test "import-from-everywhere imports stdio MCP servers from claude dir config" {
  mkdir -p "$HOME/.claude"
  cat > "$HOME/.claude/claude.json" << 'JSON'
{
  "mcpServers": {
    "my-stdio-server": {
      "command": "uv",
      "args": ["run", "python", "-m", "myserver"]
    }
  }
}
JSON

  run vakt import-from-everywhere

  [ "$status" -eq 0 ]
  [[ "$output" == *"my-stdio-server"* ]]
  assert_json_key_exists "$AGENTS_DIR/mcp-config.json" "my-stdio-server"
}

@test "import-from-everywhere imports from multiple providers in one run" {
  local cursor_dir
  cursor_dir="$(mock_provider_config cursor)"
  cat > "$cursor_dir/mcp.json" << 'JSON'
{
  "mcpServers": {
    "cursor-server": {"command": "npx", "args": ["-y", "cursor-mcp"]}
  }
}
JSON

  cat > "$HOME/.claude.json" << 'JSON'
{
  "mcpServers": {
    "claude-server": {"type": "http", "url": "https://example.com/mcp"}
  }
}
JSON

  run vakt import-from-everywhere

  [ "$status" -eq 0 ]
  assert_json_key_exists "$AGENTS_DIR/mcp-config.json" "cursor-server"
  assert_json_key_exists "$AGENTS_DIR/mcp-config.json" "claude-server"
}

@test "import-from-everywhere does not overwrite existing servers" {
  # Pre-populate mcp-config with a server
  python3 << PYEOF
import json
with open('$AGENTS_DIR/mcp-config.json') as f:
    config = json.load(f)
config['existing-server'] = {'command': 'original', 'args': []}
with open('$AGENTS_DIR/mcp-config.json', 'w') as f:
    json.dump(config, f, indent=2)
    f.write('\n')
PYEOF

  local cursor_dir
  cursor_dir="$(mock_provider_config cursor)"
  cat > "$cursor_dir/mcp.json" << 'JSON'
{
  "mcpServers": {
    "existing-server": {"command": "override-attempt", "args": []}
  }
}
JSON

  vakt import-from-everywhere

  # Original value must be preserved
  assert_json_equals "$AGENTS_DIR/mcp-config.json" "['existing-server']['command']" "original"
}

@test "import-from-everywhere is idempotent" {
  local cursor_dir
  cursor_dir="$(mock_provider_config cursor)"
  cat > "$cursor_dir/mcp.json" << 'JSON'
{
  "mcpServers": {
    "idempotent-server": {"command": "npx", "args": ["-y", "some-mcp"]}
  }
}
JSON

  vakt import-from-everywhere
  run vakt import-from-everywhere

  [ "$status" -eq 0 ]
  [[ "$output" == *"nothing new to import"* ]]
  assert_json_key_exists "$AGENTS_DIR/mcp-config.json" "idempotent-server"
}

# ── Skills import ────────────────────────────────────────────────────────────

@test "import-from-everywhere imports skills from claude skills dir" {
  mock_provider_config claude >/dev/null
  local skill_dir="$HOME/.claude/skills/my-skill"
  mkdir -p "$skill_dir"
  create_test_skill "$skill_dir" "my-skill"

  run vakt import-from-everywhere

  [ "$status" -eq 0 ]
  [[ "$output" == *"my-skill"* ]]
  assert_dir_exists "$AGENTS_DIR/skills/my-skill"
  [ -L "$AGENTS_DIR/skills/my-skill" ]
}

@test "import-from-everywhere skips skills already present" {
  mock_provider_config claude >/dev/null
  local skill_dir="$HOME/.claude/skills/existing-skill"
  mkdir -p "$skill_dir"
  create_test_skill "$skill_dir" "existing-skill"

  vakt import-from-everywhere
  run vakt import-from-everywhere

  [ "$status" -eq 0 ]
  # Should not error on already-linked skill
  assert_dir_exists "$AGENTS_DIR/skills/existing-skill"
}

@test "import-from-everywhere does not circular-link gemini native skills dir" {
  # Gemini reads ~/.agents/skills natively — import must not link it to itself
  run vakt import-from-everywhere

  [ "$status" -eq 0 ]
  # No symlink pointing back to itself should exist
  [ ! -L "$AGENTS_DIR/skills/skills" ]
}

# ── Summary output ───────────────────────────────────────────────────────────

@test "import-from-everywhere reports count of imported servers" {
  local cursor_dir
  cursor_dir="$(mock_provider_config cursor)"
  cat > "$cursor_dir/mcp.json" << 'JSON'
{
  "mcpServers": {
    "server-a": {"command": "npx", "args": []},
    "server-b": {"command": "npx", "args": []}
  }
}
JSON

  run vakt import-from-everywhere

  [ "$status" -eq 0 ]
  [[ "$output" == *"2 server(s)"* ]]
}

# ── Data-driven provider registry tests ─────────────────────────────────────
# These tests verify that import reads from paths defined in providers.json
# and that no paths are hard-coded in the import command.

@test "import reads claude primary configPath from provider registry" {
  # providers.json declares claude configPath as $HOME/.claude.json
  # The import loop should pick this up without any hard-coded path
  cat > "$HOME/.claude.json" << 'JSON'
{
  "mcpServers": {
    "registry-driven-server": {
      "command": "npx",
      "args": ["-y", "some-mcp"]
    }
  }
}
JSON

  run vakt import-from-everywhere

  [ "$status" -eq 0 ]
  [[ "$output" == *"registry-driven-server"* ]]
  assert_json_key_exists "$AGENTS_DIR/mcp-config.json" "registry-driven-server"
}

@test "import reads claude additionalImportPaths from provider registry" {
  # providers.json declares additionalImportPaths for claude as ~/.claude/claude.json
  mkdir -p "$HOME/.claude"
  cat > "$HOME/.claude/claude.json" << 'JSON'
{
  "mcpServers": {
    "additional-path-server": {
      "command": "uv",
      "args": ["run", "myserver"]
    }
  }
}
JSON

  run vakt import-from-everywhere

  [ "$status" -eq 0 ]
  [[ "$output" == *"additional-path-server"* ]]
  assert_json_key_exists "$AGENTS_DIR/mcp-config.json" "additional-path-server"
}

@test "import handles providers with syncMethod cli same as file providers" {
  # Claude has syncMethod=cli but configFormat=json — import must still read its file
  cat > "$HOME/.claude.json" << 'JSON'
{
  "mcpServers": {
    "cli-method-server": { "command": "node", "args": ["server.js"] }
  }
}
JSON

  run vakt import-from-everywhere

  [ "$status" -eq 0 ]
  assert_json_key_exists "$AGENTS_DIR/mcp-config.json" "cli-method-server"
}

@test "import uses provider serversPropertyName from registry" {
  # OpenCode uses "mcp" as serversPropertyName, not "mcpServers"
  local opencode_dir="$HOME/.config/opencode"
  mkdir -p "$opencode_dir"
  cat > "$opencode_dir/opencode.json" << 'JSON'
{
  "mcp": {
    "opencode-server": {
      "type": "local",
      "command": ["npx", "-y", "opencode-mcp"]
    }
  }
}
JSON

  run vakt import-from-everywhere

  [ "$status" -eq 0 ]
  assert_json_key_exists "$AGENTS_DIR/mcp-config.json" "opencode-server"
}

@test "import primary and additional paths both contribute to total count" {
  cat > "$HOME/.claude.json" << 'JSON'
{"mcpServers": {"primary-server": {"command": "npx", "args": []}}}
JSON
  mkdir -p "$HOME/.claude"
  cat > "$HOME/.claude/claude.json" << 'JSON'
{"mcpServers": {"additional-server": {"command": "npx", "args": []}}}
JSON

  run vakt import-from-everywhere

  [ "$status" -eq 0 ]
  [[ "$output" == *"2 server(s)"* ]]
  assert_json_key_exists "$AGENTS_DIR/mcp-config.json" "primary-server"
  assert_json_key_exists "$AGENTS_DIR/mcp-config.json" "additional-server"
}
