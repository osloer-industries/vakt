import { join, resolve } from "node:path";
import {
  type HttpsFetchTarget,
  type RemotePullBase,
  type RemoteResourceTarget,
} from "./schemas";
import { assertSafePath } from "./safe-input";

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

function resolveEnvVarName(spec: string): string {
  const varName = spec.slice("env:".length);
  if (!/^\w+$/.test(varName)) {
    throw new Error("Invalid environment variable name in URL spec");
  }
  return varName;
}

function parseRemotePullBaseFromValue(value: string, allowHttpsTree: boolean): RemotePullBase {
  const trimmed = value.replace(/\/$/, "");

  const ghMatch = /^https?:\/\/github\.com\/([^/]+\/[^/]+?)(?:\.git)?$/.exec(trimmed);
  if (ghMatch?.[1]) {
    assertGitHubOrGitLabSlug(ghMatch[1]);
    return { kind: "github", slug: ghMatch[1] };
  }

  const glMatch = /^https?:\/\/gitlab\.com\/([^/]+\/[^/]+?)(?:\.git)?$/.exec(trimmed);
  if (glMatch?.[1]) {
    assertGitHubOrGitLabSlug(glMatch[1]);
    return { kind: "gitlab", slug: glMatch[1] };
  }

  if (trimmed.startsWith("file://")) {
    const localRoot = trimmed.slice("file://".length);
    assertSafePath(localRoot);
    return { kind: "file-root", rootPath: localRoot };
  }

  if (trimmed.startsWith("/")) {
    assertSafePath(trimmed);
    return { kind: "file-root", rootPath: trimmed };
  }

  if (trimmed.startsWith("https://")) {
    if (!allowHttpsTree) {
      throw new Error(
        "remote.url cannot be a bare https URL in config; use env:VAR_NAME, github:owner/repo, or a GitHub/GitLab repo URL",
      );
    }
    return { kind: "https-tree", baseUrl: parseHttpsOutboundUrl(trimmed) };
  }

  throw new Error("Invalid remote.url");
}

/** Parse remote.url into a structured pull base (GitHub/GitLab, file roots, or env-resolved HTTPS). */
export function parseRemotePullBase(spec: string): RemotePullBase {
  const trimmed = spec.trim();
  if (trimmed.startsWith("env:")) {
    const varName = resolveEnvVarName(trimmed);
    const value = process.env[varName];
    if (value === undefined || value.length === 0) {
      throw new Error(`remote.url references unset environment variable: ${varName}`);
    }
    return parseRemotePullBaseFromValue(value, true);
  }
  if (trimmed.startsWith("github:")) {
    const slug = trimmed.slice("github:".length);
    assertGitHubOrGitLabSlug(slug);
    return { kind: "github", slug };
  }
  if (trimmed.startsWith("gitlab:")) {
    const slug = trimmed.slice("gitlab:".length);
    assertGitHubOrGitLabSlug(slug);
    return { kind: "gitlab", slug };
  }
  return parseRemotePullBaseFromValue(trimmed, false);
}

export function resolveSkillsRegistryIndexUrl(spec: string): URL {
  const trimmed = spec.trim();
  if (trimmed.startsWith("env:")) {
    const varName = resolveEnvVarName(trimmed);
    const value = process.env[varName];
    if (value === undefined || value.length === 0) {
      throw new Error(`skills.registry.url references unset environment variable: ${varName}`);
    }
    return parseHttpsOutboundUrl(value);
  }
  if (trimmed.startsWith("https://")) {
    throw new Error("skills.registry.url must use env:VAR_NAME for https URLs");
  }
  throw new Error("Invalid skills.registry.url");
}

function buildHttpsChildDocumentUrl(base: URL, child: string): URL {
  assertRemoteFilename(child);
  const basePath = base.pathname.endsWith("/") ? base.pathname : `${base.pathname}/`;
  return new URL(`${basePath}${child}${base.search}`, base.origin);
}

function httpsFetchTargetForArtifact(
  pullBase: Exclude<RemotePullBase, { kind: "file-root" }>,
  filename: string,
): HttpsFetchTarget {
  assertRemoteFilename(filename);
  switch (pullBase.kind) {
    case "github":
      return { kind: "github-raw", slug: pullBase.slug, artifact: filename };
    case "gitlab":
      return { kind: "gitlab-raw", slug: pullBase.slug, artifact: filename };
    case "https-tree":
      return { kind: "document", url: buildHttpsChildDocumentUrl(pullBase.baseUrl, filename) };
    default: {
      const exhaustive: never = pullBase;
      throw new Error(`Remote pull base is not HTTPS: ${String(exhaustive)}`);
    }
  }
}

/** Resolve a remote pull base + relative file to either https fetch plan or local file path. */
export function resolveRemoteArtifactTarget(pullBase: RemotePullBase, filename: string): RemoteResourceTarget {
  assertRemoteFilename(filename);
  if (pullBase.kind === "file-root") {
    const path = resolve(join(pullBase.rootPath, filename));
    assertSafePath(path);
    return { kind: "file", path };
  }
  const httpsBase = pullBase;
  return { kind: "https", fetch: httpsFetchTargetForArtifact(httpsBase, filename) };
}