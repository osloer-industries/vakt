import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ResolvedSandboxPolicy } from "./resolve-policy";

export interface MacSandboxCommand {
  argv: string[];
  cleanup: () => void;
}

function seatbeltPathLiteral(absPath: string): string {
  return `(subpath ${JSON.stringify(absPath)})`;
}

export function renderSeatbeltProfile(opts: {
  workspaceAbs: string;
  policy: ResolvedSandboxPolicy;
  proxyPort?: number;
}): string {
  const workspace = resolve(opts.workspaceAbs);
  const lines: string[] = ["(version 1)", "(deny default)"];

  for (const dir of ["/usr", "/lib", "/bin", "/sbin", "/System", "/private/tmp"]) {
    if (existsSync(dir)) {
      lines.push(`(allow file-read* ${seatbeltPathLiteral(dir)})`);
    }
  }
  if (existsSync(workspace)) {
    lines.push(
      `(allow file-read* ${seatbeltPathLiteral(workspace)})`,
      `(allow file-write* ${seatbeltPathLiteral(workspace)})`,
    );
  }

  for (const deny of opts.policy.readDeny) {
    lines.push(`(deny file-read* ${seatbeltPathLiteral(deny)})`);
  }
  for (const deny of opts.policy.writeDeny) {
    lines.push(`(deny file-write* ${seatbeltPathLiteral(deny)})`);
  }

  const proxyPort = opts.proxyPort;
  if (proxyPort !== undefined) {
    lines.push(`(allow network-outbound (remote tcp "localhost:${String(proxyPort)}"))`);
    if (opts.policy.networkAllow.length === 0) {
      lines.push("(deny network-outbound)");
    }
  } else if (opts.policy.networkAllow.length === 0) {
    lines.push("(deny network-outbound)");
  }

  return lines.join("\n") + "\n";
}

/** Build sandbox-exec argv with a Seatbelt profile. */
export function buildMacSandboxArgv(opts: {
  sandboxExecPath: string;
  workspaceAbs: string;
  policy: ResolvedSandboxPolicy;
  proxyPort?: number;
  command: string;
  args: string[];
}): MacSandboxCommand {
  const profileDir = mkdtempSync(join(tmpdir(), "vakt-seatbelt-"));
  const profilePath = join(profileDir, "profile.sb");
  writeFileSync(profilePath, renderSeatbeltProfile(opts), "utf-8");

  const argv: string[] = [opts.sandboxExecPath, "-p", profilePath, opts.command, ...opts.args];

  return {
    argv,
    cleanup: () => {
      rmSync(profileDir, { recursive: true, force: true });
    },
  };
}