#!/bin/bash
# Add credentials to GitHub Secrets from local credential store
# Generic tool: supports Keychain, pass, environment variables
#
# Usage: add-to-github.sh <owner/repo> [--store keychain|pass|env] [--service SERVICE_NAME] [--creds-json FILE]
#
# Examples:
#   add-to-github.sh owner/repo                                    # Auto-detect store
#   add-to-github.sh owner/repo --store keychain --service my-creds
#   add-to-github.sh owner/repo --store pass --creds-json .detected-credentials.json

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=_credential-common.sh
source "$SCRIPT_DIR/_credential-common.sh"

REPO="${1:-}"
STORE="${STORE:-auto}"
SERVICE_NAME="${SERVICE_NAME:-credentials}"
CREDENTIALS_JSON="${CREDENTIALS_JSON:-.detected-credentials.json}"

if [[ -z "$REPO" ]]; then
  echo "Usage: $0 <owner/repo> [--store keychain|pass|env] [--service SERVICE_NAME]" >&2
  exit 1
fi

credential_parse_tail_options "${@:2}"

AUDIT_REPORT="${AUDIT_REPORT:-$HOME/.agents/audit-report.json}"
SKIP_AUDIT="${SKIP_AUDIT:-false}"

credential_load_audit_failed
credential_auto_detect_store

echo "Adding credentials to GitHub Secrets for $REPO from $STORE..." >&2

# Check for gh CLI
if ! command -v gh >/dev/null 2>&1; then
  echo "✗ Error: GitHub CLI (gh) not found" >&2
  echo "ℹ Install with: brew install gh (macOS) or sudo apt install gh (Ubuntu)" >&2
  echo "ℹ Then authenticate: gh auth login" >&2
  exit 1
fi

if [[ ! -f "$CREDENTIALS_JSON" ]]; then
  echo "✗ Error: $CREDENTIALS_JSON not found" >&2
  echo "ℹ Run detect-credentials.sh first to generate the credentials list" >&2
  exit 1
fi

SUCCESS_COUNT=0
FAIL_COUNT=0

# Extract credential names from JSON
CREDENTIALS=$(grep -o '"name":"[^"]*"' "$CREDENTIALS_JSON" | cut -d'"' -f4)

for cred_name in $CREDENTIALS; do
  # Skip credentials that failed audit
  if echo " $AUDIT_FAILED " | grep -q " $cred_name "; then
    echo "⚠ Skipping $cred_name (failed audit — run audit-credentials to see why)" >&2
    FAIL_COUNT=$((FAIL_COUNT + 1))
    continue
  fi

  if ! credential_read_value "$cred_name"; then
    exit 1
  fi
  cred_value="$CRED_READ_VALUE"

  if [[ -z "$cred_value" ]]; then
    echo "✗ Failed to read $cred_name from $STORE" >&2
    FAIL_COUNT=$((FAIL_COUNT + 1))
    continue
  fi

  # Add to GitHub Secrets (never log the value)
  if gh secret set "$cred_name" -b"$cred_value" --repo "$REPO" 2>/dev/null; then
    echo "✓ Added: $cred_name" >&2
    SUCCESS_COUNT=$((SUCCESS_COUNT + 1))
  else
    echo "✗ Failed to add $cred_name (check gh authentication and repo access)" >&2
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
done

echo ""
echo "Summary: $SUCCESS_COUNT added, $FAIL_COUNT failed" >&2

# Write results (never include values)
cat > .github-secrets-result.json << EOF
{
  "repo": "$REPO",
  "store": "$STORE",
  "timestamp": "$(date -Iseconds)",
  "added": $SUCCESS_COUNT,
  "failed": $FAIL_COUNT,
  "status": "complete"
}
EOF

if [[ $FAIL_COUNT -eq 0 ]]; then
  exit 0
else
  exit 1
fi
