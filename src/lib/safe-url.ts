import { join, resolve } from "node:path";
import { assertSafePath } from "./safe-input";

/** Rebuild an https URL from user input so outbound fetch does not depend on raw file bytes. */
export function rebuildHttpsUrl(input: string): string {
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    throw new Error("Invalid URL");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("URL must use https://");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URL must not contain credentials");
  }
  if (parsed.hostname.includes("..")) {
    throw new Error("Invalid URL host");
  }
  const { protocol, host, pathname, search } = parsed;
  return `${protocol}//${host}${pathname}${search}`;
}

/** Bearer token suitable for outbound HTTPS (printable ASCII, no control chars). */
export function bearerAuthorizationHeader(secret: string): string {
  if (secret.length === 0 || !/^[\u0021-\u007E]+$/.test(secret)) {
    throw new Error("Invalid bearer token");
  }
  return `Bearer ${secret}`;
}

/**
 * Resolve outbound auth from config: only `env:VAR` is allowed (secret values are not read from config files).
 */
export function authorizationHeaderFromTokenSpec(spec: string | undefined): string | undefined {
  if (spec === undefined || spec.length === 0) {
    return undefined;
  }
  if (!spec.startsWith("env:")) {
    throw new Error('Outbound auth token must use env:VAR_NAME (not a literal secret in config)');
  }
  const varName = spec.slice("env:".length);
  if (!/^[\w]+$/.test(varName)) {
    throw new Error("Invalid environment variable name in token spec");
  }
  const secret = process.env[varName];
  if (secret === undefined || secret.length === 0) {
    return undefined;
  }
  return bearerAuthorizationHeader(secret);
}

/** Build an https URL for a path under a configured registry base (trailing slash normalized). */
export function rebuildHttpsChildUrl(base: string, childPath: string): string {
  if (!childPath || childPath.includes("..") || childPath.startsWith("/")) {
    throw new Error("Invalid remote path segment");
  }
  const normalizedBase = base.endsWith("/") ? base.slice(0, -1) : base;
  return rebuildHttpsUrl(`${normalizedBase}/${childPath}`);
}

/** Resolve a remote config base + relative file to either https or local file target. */
export function resolveRemoteResourceTarget(
  base: string,
  filename: string,
): { kind: "https"; url: string } | { kind: "file"; path: string } {
  if (!filename || filename.includes("..") || filename.startsWith("/")) {
    throw new Error("Invalid remote filename");
  }

  const trimmed = base.replace(/\/$/, "");

  const ghMatch = /^https?:\/\/github\.com\/([^/]+\/[^/]+?)(?:\.git)?$/.exec(trimmed);
  if (ghMatch) {
    return {
      kind: "https",
      url: rebuildHttpsUrl(`https://raw.githubusercontent.com/${ghMatch[1]}/main/${filename}`),
    };
  }

  const glMatch = /^https?:\/\/gitlab\.com\/([^/]+\/[^/]+?)(?:\.git)?$/.exec(trimmed);
  if (glMatch) {
    return {
      kind: "https",
      url: rebuildHttpsUrl(`https://gitlab.com/${glMatch[1]}/-/raw/main/${filename}`),
    };
  }

  if (trimmed.startsWith("file://")) {
    const localRoot = trimmed.slice("file://".length);
    const path = resolve(join(localRoot, filename));
    assertSafePath(path);
    return { kind: "file", path };
  }

  if (trimmed.startsWith("/")) {
    const path = resolve(join(trimmed, filename));
    assertSafePath(path);
    return { kind: "file", path };
  }

  return { kind: "https", url: rebuildHttpsChildUrl(trimmed, filename) };
}