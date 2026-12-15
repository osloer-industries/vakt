import {
  authorizationHeaderFromTokenSpec,
  bearerAuthorizationHeader,
  buildModelRouterChatCompletionsUrl,
  parseHttpsOutboundUrl,
  parseModelRouterBaseUrl,
} from "./safe-url";

function outboundAuthHeader(tokenSpec: string | undefined): string | undefined | null {
  if (tokenSpec === undefined || tokenSpec.length === 0) {
    return undefined;
  }
  try {
    return authorizationHeaderFromTokenSpec(tokenSpec);
  } catch {
    return null;
  }
}

/** Fetch bytes over HTTPS using a sanitized URL object (not raw config strings). */
export async function fetchHttpsResource(endpoint: URL, tokenSpec?: string): Promise<string | null> {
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

/** Parse a configured registry HTTPS URL at a command boundary. */
export function parseRegistryHttpsUrl(configuredUrl: string): URL {
  return parseHttpsOutboundUrl(configuredUrl);
}

/** Resolve model-router chat/completions URL at startup (command boundary). */
export function resolveModelRouterChatEndpoint(configuredBaseUrl: string): URL {
  const base = parseModelRouterBaseUrl(configuredBaseUrl);
  return buildModelRouterChatCompletionsUrl(base);
}