# shellcheck shell=bash
# Shared helpers for export-credentials scripts (sourced, not executed).

credential_parse_tail_options() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --store)
        STORE="$2"
        shift 2
        ;;
      --service)
        SERVICE_NAME="$2"
        shift 2
        ;;
      --creds-json)
        CREDENTIALS_JSON="$2"
        shift 2
        ;;
      *)
        shift
        ;;
    esac
  done
}

credential_auto_detect_store() {
  if [[ "$STORE" != "auto" && -n "$STORE" ]]; then
    return 0
  fi
  if command -v security >/dev/null 2>&1 && [[ "$(uname)" = "Darwin" ]]; then
    STORE="keychain"
  elif command -v pass >/dev/null 2>&1; then
    STORE="pass"
  else
    STORE="env"
  fi
}

credential_load_audit_failed() {
  AUDIT_FAILED=""
  if [[ "${SKIP_AUDIT:-false}" != "true" ]] && [[ -f "${AUDIT_REPORT:-}" ]]; then
    # shellcheck disable=SC2002
    AUDIT_FAILED=$(tr -d '\n\r ' < "$AUDIT_REPORT" | grep -o '"failed":\[[^]]*\]' | grep -o '"[A-Z_][A-Z0-9_]*"' | tr -d '"' | tr '\n' ' ' || true)
    if [[ -n "$AUDIT_FAILED" ]]; then
      echo "Audit report found — skipping failed credentials: $AUDIT_FAILED" >&2
    fi
  fi
}

credential_read_value() {
  local cred_name="$1"
  local cred_value=""
  case "$STORE" in
    keychain)
      cred_value=$(security find-generic-password -s "$SERVICE_NAME" -a "$cred_name" -w 2>/dev/null || echo "")
      ;;
    pass)
      if [[ -f "$HOME/.password-store/$cred_name.gpg" ]]; then
        cred_value=$(pass show "$cred_name" 2>/dev/null | head -1 || echo "")
      fi
      ;;
    env)
      cred_value="${!cred_name:-}"
      ;;
    *)
      echo "ERROR: Unknown credential store: $STORE" >&2
      return 1
      ;;
  esac
  printf '%s' "$cred_value"
}