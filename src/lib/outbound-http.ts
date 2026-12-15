import type { HttpsFetchTarget } from "./schemas";
import {
  authorizationHeaderFromTokenSpec,
  bearerAuthorizationHeader,
  buildModelRouterChatCompletionsUrl,
  parseModelRouterBaseUrl,
} from "./safe-url";

const GITHUB_RAW_ORIGIN = "https://raw.githubusercontent.com";
const GITLAB_ORIGIN = "https://gitlab.com";

function assertGitHubOrGitLabSlug(slug: string): void {
  if (!/^[\w.-]+\/[\w.-]+$/.test(slug)) {
    throw new Error("Invalid repository slug");
  }
}

function assertArtifactName(artifact: string): void {
  if (!artifact || artifact.includes("..") || artifact.startsWith("/")) {
    throw new Error("Invalid remote artifact path");
  }
}

function githubRawArtifactUrl(slug: string, artifact: string): URL {
  assertGitHubOrGitLabSlug(slug);
  assertArtifactName(artifact);
  const url = new URL(`${GITHUB_RAW_ORIGIN}/${slug}/main/${artifact}`);
  if (url.origin !== GITHUB_RAW_ORIGIN) {
    throw new Error("Refusing non-GitHub raw URL");
  }
  return url;
}

function gitLabRawArtifactUrl(slug: string, artifact: string): URL {
  assertGitHubOrGitLabSlug(slug);
  assertArtifactName(artifact);
  const url = new URL(`${GITLAB_ORIGIN}/${slug}/-/raw/main/${artifact}`);
  if (url.origin !== GITLAB_ORIGIN) {
    throw new Error("Refusing non-GitLab raw URL");
  }
  return url;
}

function endpointForHttpsFetch(target: HttpsFetchTarget): URL {
  switch (target.kind) {
    case "github-raw":
      return githubRawArtifactUrl(target.slug, target.artifact);
    case "gitlab-raw":
      return gitLabRawArtifactUrl(target.slug, target.artifact);
    case "document":
      return target.url;
    default: {
      const exhaustive: never = target;
      throw new Error(`Unknown HTTPS fetch target: ${String(exhaustive)}`);
    }
  }
}

function outboundAuthHeader(tokenSpec: string | undefined): string | undefined | null {
  if (tokenSpec === undefined || tokenSpec.length === 0) {
    return undefined;
  }
  if (!tokenSpec.startsWith("env:")) {
    return null;
  }
  const varName = tokenSpec.slice("env:".length);
  if (!/^\w+$/.test(varName)) {
    return null;
  }
  try {
    return authorizationHeaderFromTokenSpec(tokenSpec);
  } catch {
    return null;
  }
}

/** Fetch bytes over HTTPS using a fixed-origin or env-resolved fetch plan. */
export async function fetchHttpsDocument(target: HttpsFetchTarget, tokenSpec?: string): Promise<string | null> {
  const endpoint = endpointForHttpsFetch(target);
  if (endpoint.protocol !== "https:") {
    return null;
  }

  const headers: Record<string, string> = { "User-Agent": "vakt/1.0.0" };
  const authorization = outboundAuthHeader(tokenSpec);
  if (authorization === null) {
    return null;
  }
  if (authorization !== undefined) {
    headers["Authorization"] = authorization;
  }

  try {
    const resp = await fetch(endpoint, { headers, signal: AbortSignal.timeout(15000) });
    if (!resp.ok) return null;
    return await resp.text();
  } catch {
    return null;
  }
}

/** POST JSON to a validated model-router upstream (https or loopback http). */
export async function postModelRouterJson(
  chatCompletionsEndpoint: URL,
  jsonBody: string,
  bearerSecret?: string,
): Promise<Response> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (bearerSecret !== undefined) {
    headers["Authorization"] = bearerAuthorizationHeader(bearerSecret);
  }

  return fetch(chatCompletionsEndpoint, {
    method: "POST",
    headers,
    body: jsonBody,
    signal: AbortSignal.timeout(60_000),
  });
}

/** Resolve model-router chat/completions URL at startup (command boundary). */
export function resolveModelRouterChatEndpoint(configuredBaseUrl: string): URL {
  const base = parseModelRouterBaseUrl(configuredBaseUrl);
  return buildModelRouterChatCompletionsUrl(base);
}