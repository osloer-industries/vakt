import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { arch, platform } from "node:os";
import { join } from "node:path";
import { ciExecFile } from "./ci-env.ts";

export const SHELLCHECK_VERSION = "0.10.0";

type ShellcheckAsset = {
  readonly archiveName: string;
  readonly sha256: string;
  readonly binaryInside: string;
};

function resolveShellcheckAsset(): ShellcheckAsset {
  const versionTag = `v${SHELLCHECK_VERSION}`;
  const prefix = `shellcheck-${versionTag}`;
  if (platform() === "linux" && arch() === "x64") {
    return {
      archiveName: `${prefix}.linux.x86_64.tar.xz`,
      sha256: "6c881ab0698e4e6ea235245f22832860544f17ba386442fe7e9d629f8cbedf87",
      binaryInside: `${prefix}/shellcheck`,
    };
  }
  if (platform() === "darwin" && arch() === "arm64") {
    return {
      archiveName: `${prefix}.darwin.aarch64.tar.xz`,
      sha256: "bbd2f14826328eee7679da7221f2bc3afb011f6a928b848c80c321f6046ddf81",
      binaryInside: `${prefix}/shellcheck`,
    };
  }
  if (platform() === "darwin" && arch() === "x64") {
    return {
      archiveName: `${prefix}.darwin.x86_64.tar.xz`,
      sha256: "ef27684f23279d112d8ad84e0823642e43f838993bbb8c0963db9b58a90464c2",
      binaryInside: `${prefix}/shellcheck`,
    };
  }
  throw new Error(
    `shellcheck CI download is not configured for ${platform()}/${arch()}`,
  );
}

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function downloadShellcheckArchive(url: string, dest: string): void {
  ciExecFile("/usr/bin/curl", [
    "-fsSL",
    "--proto",
    "=https",
    "--tlsv1.2",
    "--proto-redir",
    "=https",
    url,
    "-o",
    dest,
  ]);
}

/** Download and verify a pinned shellcheck release binary when missing from the cache. */
export function ensureShellcheckBinary(): string {
  const asset = resolveShellcheckAsset();
  const cacheRoot = join(process.cwd(), ".cache", `shellcheck-${SHELLCHECK_VERSION}`);
  const archivePath = join(cacheRoot, asset.archiveName);
  const binaryPath = join(cacheRoot, asset.binaryInside);

  if (existsSync(binaryPath)) {
    return binaryPath;
  }

  mkdirSync(cacheRoot, { recursive: true });

  const url =
    `https://github.com/koalaman/shellcheck/releases/download/v${SHELLCHECK_VERSION}/${asset.archiveName}`;

  downloadShellcheckArchive(url, archivePath);

  const digest = sha256File(archivePath);
  if (digest !== asset.sha256) {
    throw new Error(
      `shellcheck archive checksum mismatch: expected ${asset.sha256}, got ${digest}`,
    );
  }

  ciExecFile("/usr/bin/tar", [
    "xJf",
    archivePath,
    "-C",
    cacheRoot,
    asset.binaryInside,
  ]);

  if (!existsSync(binaryPath)) {
    throw new Error(`shellcheck binary missing after extract: ${binaryPath}`);
  }

  chmodSync(binaryPath, 0o755);
  return binaryPath;
}