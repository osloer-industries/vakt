#!/usr/bin/env bash
# Backend-neutral sandbox conformance assertions (docs/sandbox/conformance-contract.md).
# Drivers set SANDBOX_CONF_CONTAINER_ID and implement sandbox_conf_exec / sandbox_conf_destroy.

# shellcheck disable=SC2034  # used by driver bats files
SANDBOX_CONF_REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

# @param container_id
conformance_inspect_host_config() {
  local container_id="$1"
  docker_with_timeout inspect \
    --format '{{json .HostConfig}}' \
    "$container_id"
}

# SC-HOST-04 — container `Config.User` (Docker sets User on Config, not HostConfig)
# @param container_id
conformance_assert_config_user_non_root() {
  local container_id="$1"
  local uid
  uid="$(docker_with_timeout inspect --format '{{.Config.User}}' "$container_id")"
  if [[ -z "$uid" || "$uid" == "0" || "$uid" == "0:0" || "$uid" == "root" ]]; then
    echo "SC-HOST-04: expected non-root Config.User (got '$uid')" >&2
    return 1
  fi
}

# SC-HOST-01 .. SC-HOST-07 — HostConfig boundary flags (Docker inspect; reusable field names).
# @param host_config_json  output of conformance_inspect_host_config
# @param workspace_suffix  optional: "rw" or "ro" for SC-HOST-07; omit or pass "" to skip
conformance_assert_hostconfig_contract() {
  local host_json="$1"
  local workspace_suffix=""
  if [[ $# -ge 2 ]]; then
    workspace_suffix="$2"
  fi

  echo "$host_json" | jq -e '.CapDrop | index("ALL") != null' > /dev/null \
    || { echo "SC-HOST-01: expected CapDrop ALL" >&2; return 1; }

  echo "$host_json" | jq -e '
    [.SecurityOpt[]? | select(. == "no-new-privileges:true")] | length > 0
  ' > /dev/null || { echo "SC-HOST-02: expected no-new-privileges" >&2; return 1; }

  echo "$host_json" | jq -e '.ReadonlyRootfs == true' > /dev/null \
    || { echo "SC-HOST-03: expected ReadonlyRootfs" >&2; return 1; }

  echo "$host_json" | jq -e '.Tmpfs["/tmp"] != null and .Tmpfs["/tmp"] != ""' > /dev/null \
    || { echo "SC-HOST-03: expected tmpfs /tmp" >&2; return 1; }


  echo "$host_json" | jq -e '(.PidsLimit // 0) > 0' > /dev/null \
    || { echo "SC-HOST-05: expected PidsLimit > 0" >&2; return 1; }

  if echo "$host_json" | jq -e '
    (.SecurityOpt // []) | any(. == "seccomp=unconfined")
  ' > /dev/null 2>&1; then
    echo "SC-HOST-06: seccomp must not be unconfined" >&2
    return 1
  fi
  # Engines that echo create-time SeccompProfile must use Docker default, not custom/unconfined.
  if echo "$host_json" | jq -e '.SeccompProfile != null and (.SeccompProfile | type) == "object"' \
    > /dev/null 2>&1; then
    echo "$host_json" | jq -e '.SeccompProfile.Name == "default"' > /dev/null \
      || { echo "SC-HOST-06: unexpected SeccompProfile.Name" >&2; return 1; }
  fi

  if [[ -n "$workspace_suffix" ]]; then
    echo "$host_json" | jq -e --arg suf "$workspace_suffix" '
      (.Binds // []) | map(select(test(":/workspace:" + $suf + "$"))) | length > 0
    ' > /dev/null || {
      echo "SC-HOST-07: expected /workspace bind suffix :$workspace_suffix" >&2
      return 1
    }
  fi
}

# SC-HOST-04 runtime — non-root uid inside the container
conformance_assert_non_root_exec() {
  local uid
  uid="$(sandbox_conf_exec "id -u")"
  uid="${uid//$'\r'/}"
  uid="${uid//$'\n'/}"
  if [[ -z "$uid" || "$uid" == "0" ]]; then
    echo "SC-HOST-04: id -u inside sandbox expected non-zero, got '$uid'" >&2
    return 1
  fi
}

# SC-FS-01 — cannot write outside workspace/tmp on read-only rootfs
conformance_assert_rootfs_write_denied() {
  if sandbox_conf_exec "sh -c 'echo x > /etc/vakt-conformance-probe'"; then
    echo "SC-FS-01: write to /etc should fail under read-only rootfs" >&2
    return 1
  fi
}

# SC-FS-02 — read-only workspace bind
conformance_assert_workspace_ro_write_denied() {
  if sandbox_conf_exec "sh -c 'echo x > /workspace/vakt-ro-probe'"; then
    echo "SC-FS-02: write to /workspace should fail with :ro mount" >&2
    return 1
  fi
}

# SC-HOST-08 — egress blocked under network=none
conformance_assert_egress_denied() {
  if sandbox_conf_exec "sh -c 'curl -fsS --max-time 3 https://example.com >/dev/null'"; then
    echo "SC-HOST-08: outbound HTTPS should fail with network=none" >&2
    return 1
  fi
  if sandbox_conf_exec "sh -c 'wget -q -O /dev/null --timeout=3 https://example.com'"; then
    echo "SC-HOST-08: outbound HTTPS (wget) should fail with network=none" >&2
    return 1
  fi
}

# SC-PRIV-01 — cannot perform cap-boundary operations (e.g. mount) without privileges
conformance_assert_privilege_escalation_denied() {
  if sandbox_conf_exec "sh -c 'mkdir -p /tmp/mnt && mount -t tmpfs tmpfs /tmp/mnt'"; then
    echo "SC-PRIV-01: mount should fail without CAP_SYS_ADMIN in hardened sandbox" >&2
    return 1
  fi
}