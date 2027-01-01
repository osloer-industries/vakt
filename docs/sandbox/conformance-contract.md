# Sandbox isolation conformance contract

Backend-neutral baseline every `SandboxProvider` must satisfy in CI (#191, ADR
[0005](../adr/0005-sandbox-provider.md)). The contract is enforced by
`tests/sandbox-conformance/conformance_helper.bash` and executed against live
containers in `tests/docker/sandbox-conformance.bats` (Docker job `docker-e2e`).

Future backends (#62–#69, #71) ship a thin bats driver that sources the same
helper and supplies `SANDBOX_CONFORMANCE_*` hooks (create session, exec, destroy,
inspect boundary).

## Assertions

| ID | Property | Verification |
| --- | --- | --- |
| **SC-HOST-01** | Capability drop | Boundary config drops all caps (`CapDrop` contains `ALL` for Docker). |
| **SC-HOST-02** | No new privileges | `no-new-privileges` enabled (Docker `SecurityOpt`). |
| **SC-HOST-03** | Read-only root | Root filesystem read-only; writable `/tmp` tmpfs (and `/workspace` tmpfs when no repo bind). |
| **SC-HOST-04** | Non-root user | Container `User` is not root; `id -u` ≠ 0 inside the sandbox. |
| **SC-HOST-05** | PID limit | Positive `PidsLimit` applied at boundary. |
| **SC-HOST-06** | Seccomp | Default syscall profile (`seccomp=default` / Docker `SeccompProfile.Name=default`), not `unconfined`. |
| **SC-HOST-07** | Workspace mount | Repo bind uses configured mode (`rw` default; `:ro` when `workspaceReadOnly` / `workspaceMount=ro`). |
| **SC-HOST-08** | Network egress | With `network=none`, outbound TCP (e.g. `curl`/`wget` to a public host) fails. |
| **SC-FS-01** | Rootfs writes | Writing outside `/workspace` and `/tmp` fails under read-only rootfs. |
| **SC-FS-02** | Read-only workspace | With `:ro` workspace, writes under `/workspace` fail. |
| **SC-PRIV-01** | Privilege escalation | Cap-boundary operations (e.g. `mount` without `CAP_SYS_ADMIN`) fail. |

## Docker reference mapping

| Contract ID | Docker `HostConfig` / runtime check |
| --- | --- |
| SC-HOST-01 | `CapDrop: ["ALL"]` |
| SC-HOST-02 | `SecurityOpt` includes `no-new-privileges:true` |
| SC-HOST-03 | `ReadonlyRootfs: true`, `Tmpfs["/tmp"]` set |
| SC-HOST-04 | `Config.User` set; exec `id -u` |
| SC-HOST-05 | `PidsLimit` > 0 |
| SC-HOST-06 | No `seccomp=unconfined`; if `SeccompProfile` is echoed, `Name` is `default` |
| SC-HOST-07 | `Binds` suffix `:ro` or `:rw` |
| SC-HOST-08 | `NetworkMode: none` + failed egress probe |
| SC-FS-01 | exec write to `/etc/conformance-probe` → non-zero exit |
| SC-FS-02 | exec write to `/workspace/ro-probe` → non-zero exit |
| SC-PRIV-01 | `mount -t tmpfs` → non-zero exit |

## Opt-outs (Docker `runtime.docker`)

Hardening is on by default. Relaxed settings require explicit config (auditable
in `config.json`):

| Field | Default | Opt-out value | Effect |
| --- | --- | --- | --- |
| `capDropAll` | `true` | `false` | Keep image capability set |
| `noNewPrivileges` | `true` | `false` | Allow setuid-based escalation |
| `readonlyRootfs` | `true` | `false` | Writable container root |
| `runAsNonRoot` | `true` | `false` | Run as image user (often root) |
| `pidsLimit` | `256` | `0` | Omit PID cgroup limit |
| `seccompProfile` | `"default"` | `"unconfined"` | Disable default seccomp |
| `workspaceReadOnly` | `false` | `true` | `:ro` repo bind mount |

Per-session override: `workspaceMount` on `SandboxCreateOpts` (`agent start`
when exposed).

See [sandbox-docker.md](../playbooks/sandbox-docker.md) for operator examples.
