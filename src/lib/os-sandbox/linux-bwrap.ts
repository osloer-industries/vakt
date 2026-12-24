import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { ResolvedSandboxPolicy } from "./resolve-policy";

export interface LinuxSandboxCommand {
  /** argv for Bun.spawn — no shell. */
  argv: string[];
}

function pushRoBind(args: string[], source: string, dest: string): void {
  args.push("--ro-bind", source, dest);
}

function pushBind(args: string[], source: string, dest: string): void {
  args.push("--bind", source, dest);
}

function systemRoBinds(args: string[]): void {
  pushRoBind(args, "/", "/");
  for (const dir of ["/usr", "/lib", "/lib64", "/bin", "/sbin", "/etc"]) {
    if (existsSync(dir)) pushRoBind(args, dir, dir);
  }
}

/** Build a bubblewrap invocation that enforces {@link ResolvedSandboxPolicy}. */
export function buildLinuxBwrapArgv(opts: {
  bwrapPath: string;
  workspaceAbs: string;
  policy: ResolvedSandboxPolicy;
  proxyPort?: number;
  command: string;
  args: string[];
  extraEnv?: Record<string, string>;
}): LinuxSandboxCommand {
  const argv: string[] = [
    opts.bwrapPath,
    "--unshare-pid",
    "--die-with-parent",
    "--new-session",
    "--share-net",
  ];

  systemRoBinds(argv);

  argv.push("--tmpfs", "/tmp");

  const workspace = resolve(opts.workspaceAbs);
  if (existsSync(workspace)) {
    pushBind(argv, workspace, workspace);
  }
  argv.push("--proc", "/proc");
  argv.push("--dev", "/dev");
  argv.push("--chdir", workspace);

  for (const deny of opts.policy.readDeny) {
    if (existsSync(deny)) {
      pushRoBind(argv, "/dev/null", deny);
    }
  }

  const proxyPort = opts.proxyPort;
  if (proxyPort !== undefined) {
    const proxyUrl = `http://127.0.0.1:${String(proxyPort)}`;
    argv.push("--setenv", "HTTP_PROXY", proxyUrl);
    argv.push("--setenv", "HTTPS_PROXY", proxyUrl);
    argv.push("--setenv", "http_proxy", proxyUrl);
    argv.push("--setenv", "https_proxy", proxyUrl);
    argv.push("--setenv", "ALL_PROXY", proxyUrl);
    argv.push("--setenv", "NO_PROXY", "127.0.0.1,localhost");
  }

  if (opts.extraEnv) {
    for (const [key, value] of Object.entries(opts.extraEnv)) {
      argv.push("--setenv", key, value);
    }
  }

  argv.push("--");
  argv.push(opts.command, ...opts.args);

  return { argv };
}