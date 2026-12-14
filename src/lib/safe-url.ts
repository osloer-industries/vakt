import { join, resolve } from "node:path";
import { type RemoteResourceTarget } from "./schemas";
import { assertSafePath } from "./safe-input";

const GITHUB_RAW_ORIGIN = "https://raw.githubusercontent.com";
const GITLAB_ORIGIN = "https://gitlab.com";

function assertHttpsNoCredentials(parsed: URL): void {
  if (parsed.username || parsed.password) {
    throw new Error("URL must not contain credentials");
  }
  if (parsed.hostname.includes("..")) {
    throw new Error("Invalid URL host");
  }
}

/** Rebuild an https URL from user input so outbound fetch does not depend on raw file bytes. */
export function rebuildHttpsUrl(input: string): string {
  return parseHttpsOutboundUrl(input).href;
}

/** Parse and sanitize an outbound https URL for network requests. */
export function parseHttpsOutboundUrl(input: string): URL {
  if (!URL.canParse(input)) {
    throw new Error("Invalid URL");
  }
  const parsed = new URL(input);
  if (parsed.protocol !== "https:") {
    throw new Error("URL must use https://");
  }
  assertHttpsNoCredentials(parsed);
  const { host, pathname, search } = parsed;
  if (pathname.includes("..")) {
    throw new Error("Invalid URL path");
  }
  return new URL(`${pathname}${search}`, `https://${host}`);
}

export function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "::1";
}

/** Model-router upstream base: https everywhere, or http only on loopback. */
export function parseModelRouterBaseUrl(input: string): URL {
  if (!URL.canParse(input)) {
    throw new Error("Invalid URL");
  }
  const parsed = new URL(input);
  if (parsed.protocol === "https:") {
    assertHttpsNoCredentials(parsed);
    const { host, pathname, search } = parsed;
    if (pathname.includes("..")) {
      throw new Error("Invalid URL path");
    }
    return new URL(`${pathname}${search}`, `https://${host}`);
  }
  if (parsed.protocol === "http:" && isLoopbackHost(parsed.hostname)) {
    assertHttpsNoCredentials(parsed);
    const { host, pathname, search } = parsed;
    if (pathname.includes("..")) {
      throw new Error("Invalid URL path");
    }
    return new URL(`${pathname}${search}`, `http://${host}`);
  }
  throw new Error("URL must use https:// or http:// on localhost");
}

/** Append OpenAI-style chat/completions under the configured model-router base path. */
export function buildModelRouterChatCompletionsUrl(base: URL): URL {
  const basePath = base.pathname.endsWith("/") ? base.pathname : `${base.pathname}/`;
  return new URL(`${basePath}chat/completions${base.search}`, base.origin);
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
  if (!/^\w+$/.test(varName)) {
    throw new Error("Invalid environment variable name in token spec");
  }
  const secret = process.env[varName];
  if (secret === undefined || secret.length === 0) {
    return undefined;
  }
  return bearerAuthorizationHeader(secret);
}

function assertRemoteFilename(filename: string): void {
  if (!filename || filename.includes("..") || filename.startsWith("/")) {
    throw new Error("Invalid remote filename");
  }
}

function assertGitHubOrGitLabSlug(slug: string): void {
  if (!/^[\w.-]+\/[\w.-]+$/.test(slug)) {
    throw new Error("Invalid repository slug");
  }
}

/** Build an https URL for a path under a configured registry base (trailing slash normalized). */
export function rebuildHttpsChildUrl(base: string, childPath: string): string {
  if (!childPath || childPath.includes("..") || childPath.startsWith("/")) {
    throw new Error("Invalid remote path segment");
  }
  const normalizedBase = base.endsWith("/") ? base.slice(0, -1) : base;
  return parseHttpsOutboundUrl(`${normalizedBase}/${childPath}`).href;
}

function gitHubRawArtifactUrl(slug: string, filename: string): URL {
  assertGitHubOrGitLabSlug(slug);
  assertRemoteFilename(filename);
  const url = new URL(`${GITHUB_RAW_ORIGIN}/${slug}/main/${filename}`);
  if (url.origin !== GITHUB_RAW_ORIGIN) {
    throw new Error("Refusing non-GitHub raw URL");
  }
  return url;
}

function gitLabRawArtifactUrl(slug: string, filename: string): URL {
  assertGitHubOrGitLabSlug(slug);
  assertRemoteFilename(filename);
  const url = new URL(`${GITLAB_ORIGIN}/${slug}/-/raw/main/${filename}`);
  if (url.origin !== GITLAB_ORIGIN) {
    throw new Error("Refusing non-GitLab raw URL");
  }
  return url;
}

/** Resolve a remote config base + relative file to either https or local file target. */
export function resolveRemoteResourceTarget(base: string, filename: string): RemoteResourceTarget {
  assertRemoteFilename(filename);

  const trimmed = base.replace(/\/$/, "");

  const ghMatch = /^https?:\/\/github\.com\/([^/]+\/[^/]+?)(?:\.git)?$/.exec(trimmed);
  if (ghMatch?.[1]) {
    return { kind: "https", url: gitHubRawArtifactUrl(ghMatch[1], filename) };
  }

  const glMatch = /^https?:\/\/gitlab\.com\/([^/]+\/[^/]+?)(?:\.git)?$/.exec(trimmed);
  if (glMatch?.[1]) {
    return { kind: "https", url: gitLabRawArtifactUrl(glMatch[1], filename) };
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

  const childHref = rebuildHttpsChildUrl(trimmed, filename);
  return { kind: "https", url: parseHttpsOutboundUrl(childHref) };
}