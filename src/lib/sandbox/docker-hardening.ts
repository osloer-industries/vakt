import { DockerRuntimeConfigSchema, type DockerRuntimeConfigInput } from "../schemas";

/** Tmpfs mount options for hardened sandboxes (Docker HostConfig.Tmpfs values). */
export const DOCKER_SANDBOX_TMPFS_TMP = "rw,nosuid,nodev,noexec,size=64m";
export const DOCKER_SANDBOX_TMPFS_WORKSPACE = "rw,nosuid,nodev,size=512m";

export interface DockerHardeningResolved {
  capDropAll: boolean;
  noNewPrivileges: boolean;
  readonlyRootfs: boolean;
  runAsNonRoot: boolean;
  user: string;
  pidsLimit: number;
  seccompProfile: "default" | "unconfined";
  workspaceReadOnly: boolean;
}

export function resolveDockerHardening(
  dockerBlock?: DockerRuntimeConfigInput,
): DockerHardeningResolved {
  const parsed = DockerRuntimeConfigSchema.parse(dockerBlock ?? {});
  return {
    capDropAll: parsed.capDropAll,
    noNewPrivileges: parsed.noNewPrivileges,
    readonlyRootfs: parsed.readonlyRootfs,
    runAsNonRoot: parsed.runAsNonRoot,
    user: parsed.user,
    pidsLimit: parsed.pidsLimit,
    seccompProfile: parsed.seccompProfile,
    workspaceReadOnly: parsed.workspaceReadOnly,
  };
}

export interface BuildDockerHostConfigParams {
  hardening: DockerHardeningResolved;
  network: "none" | "bridge";
  repo?: string | undefined;
  /** Per-create override; falls back to config `workspaceReadOnly` when unset. */
  workspaceMount?: "rw" | "ro" | undefined;
  memoryBytes?: number | undefined;
  nanoCpus?: number | undefined;
}

/**
 * Maps vakt docker runtime + create options to a Docker Engine `HostConfig` object.
 * Used by {@link DockerSandboxProvider} and unit-tested in isolation.
 */
export function buildDockerSandboxHostConfig(
  params: BuildDockerHostConfigParams,
): Record<string, unknown> {
  const { hardening, network, repo, memoryBytes, nanoCpus } = params;

  const mountMode: "rw" | "ro" = params.workspaceMount
    ?? (hardening.workspaceReadOnly ? "ro" : "rw");

  const hostConfig: Record<string, unknown> = { NetworkMode: network };

  if (repo !== undefined) {
    hostConfig.Binds = [`${repo}:/workspace:${mountMode}`];
  }
  if (memoryBytes !== undefined) {
    hostConfig.Memory = memoryBytes;
  }
  if (nanoCpus !== undefined) {
    hostConfig.NanoCpus = nanoCpus;
  }
  if (hardening.capDropAll) {
    hostConfig.CapDrop = ["ALL"];
  }

  const securityOpt: string[] = [];
  if (hardening.noNewPrivileges) {
    securityOpt.push("no-new-privileges:true");
  }
  if (hardening.seccompProfile === "unconfined") {
    securityOpt.push("seccomp=unconfined");
  } else {
    hostConfig.SeccompProfile = { Name: "default" };
  }
  if (securityOpt.length > 0) {
    hostConfig.SecurityOpt = securityOpt;
  }

  if (hardening.readonlyRootfs) {
    hostConfig.ReadonlyRootfs = true;
    const tmpfs: Record<string, string> = { "/tmp": DOCKER_SANDBOX_TMPFS_TMP };
    if (repo === undefined) {
      tmpfs["/workspace"] = DOCKER_SANDBOX_TMPFS_WORKSPACE;
    }
    hostConfig.Tmpfs = tmpfs;
  }

  if (hardening.pidsLimit > 0) {
    hostConfig.PidsLimit = hardening.pidsLimit;
  }

  return hostConfig;
}

/** Docker Engine sets `User` on the container config, not `HostConfig`. */
export function resolveDockerContainerUser(
  hardening: DockerHardeningResolved,
): string | undefined {
  if (!hardening.runAsNonRoot) {
    return undefined;
  }
  return hardening.user;
}