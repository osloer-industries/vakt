import { describe, it, expect } from "bun:test";
import {
  buildDockerSandboxHostConfig,
  resolveDockerContainerUser,
  resolveDockerHardening,
  DOCKER_SANDBOX_TMPFS_TMP,
  DOCKER_SANDBOX_TMPFS_WORKSPACE,
} from "./docker-hardening";

describe("resolveDockerHardening", () => {
  it("applies secure defaults when config block is empty", () => {
    const h = resolveDockerHardening({});
    expect(h.capDropAll).toBe(true);
    expect(h.noNewPrivileges).toBe(true);
    expect(h.readonlyRootfs).toBe(true);
    expect(h.runAsNonRoot).toBe(true);
    expect(h.user).toBe("1000:1000");
    expect(h.pidsLimit).toBe(256);
    expect(h.seccompProfile).toBe("default");
    expect(h.workspaceReadOnly).toBe(false);
  });

  it("honours documented opt-outs", () => {
    const h = resolveDockerHardening({
      capDropAll: false,
      noNewPrivileges: false,
      readonlyRootfs: false,
      runAsNonRoot: false,
      pidsLimit: 0,
      seccompProfile: "unconfined",
      workspaceReadOnly: true,
      user: "2000:2000",
    });
    expect(h.capDropAll).toBe(false);
    expect(h.noNewPrivileges).toBe(false);
    expect(h.readonlyRootfs).toBe(false);
    expect(h.runAsNonRoot).toBe(false);
    expect(h.pidsLimit).toBe(0);
    expect(h.seccompProfile).toBe("unconfined");
    expect(h.workspaceReadOnly).toBe(true);
    expect(h.user).toBe("2000:2000");
  });
});

describe("buildDockerSandboxHostConfig", () => {
  const hardened = resolveDockerHardening({});

  it("maps hardened defaults to Docker HostConfig", () => {
    const hc = buildDockerSandboxHostConfig({
      hardening: hardened,
      network: "none",
    });

    expect(hc.NetworkMode).toBe("none");
    expect(hc.CapDrop).toEqual(["ALL"]);
    expect(hc.SecurityOpt).toEqual(["no-new-privileges:true"]);
    expect(hc.ReadonlyRootfs).toBe(true);
    expect(hc.Tmpfs).toEqual({
      "/tmp": DOCKER_SANDBOX_TMPFS_TMP,
      "/workspace": DOCKER_SANDBOX_TMPFS_WORKSPACE,
    });
    expect(hc.PidsLimit).toBe(256);
    expect(resolveDockerContainerUser(hardened)).toBe("1000:1000");
    expect(hc.SeccompProfile).toEqual({ Name: "default" });
  });

  it("bind-mounts repo rw by default and ro when configured", () => {
    const rw = buildDockerSandboxHostConfig({
      hardening: hardened,
      network: "none",
      repo: "/host/proj",
    });
    expect(rw.Binds).toEqual(["/host/proj:/workspace:rw"]);
    expect(rw.Tmpfs).toEqual({ "/tmp": DOCKER_SANDBOX_TMPFS_TMP });

    const roConfig = resolveDockerHardening({ workspaceReadOnly: true });
    const ro = buildDockerSandboxHostConfig({
      hardening: roConfig,
      network: "none",
      repo: "/host/proj",
    });
    expect(ro.Binds).toEqual(["/host/proj:/workspace:ro"]);

    const roOverride = buildDockerSandboxHostConfig({
      hardening: hardened,
      network: "none",
      repo: "/host/proj",
      workspaceMount: "ro",
    });
    expect(roOverride.Binds).toEqual(["/host/proj:/workspace:ro"]);
  });

  it("omits hardening fields when opt-out flags disable them", () => {
    const relaxed = resolveDockerHardening({
      capDropAll: false,
      noNewPrivileges: false,
      readonlyRootfs: false,
      runAsNonRoot: false,
      pidsLimit: 0,
      seccompProfile: "unconfined",
    });
    const hc = buildDockerSandboxHostConfig({
      hardening: relaxed,
      network: "bridge",
    });

    expect(hc.CapDrop).toBeUndefined();
    expect(hc.ReadonlyRootfs).toBeUndefined();
    expect(hc.PidsLimit).toBeUndefined();
    expect(resolveDockerContainerUser(relaxed)).toBeUndefined();
    expect(hc.SeccompProfile).toBeUndefined();
    expect(hc.SecurityOpt).toEqual(["seccomp=unconfined"]);
  });
});