import type { ModelRouter } from "./schemas";
import type { AuditStore } from "./audit";
import { buildSignals, selectBackend } from "./router";
import { resolveModelRouterChatEndpoint } from "./outbound-http";
import { extractModelFromBody, extractStreamFlag } from "./router-usage";
import { recordRoutingRejection, walkBackendChain } from "./router-server-chain";

export interface ResolvedModelRouterBackend {
  name: string;
  chatEndpoint: URL;
  apiKey?: string;
  model?: string;
  pricing?: {
    inputPerMTok: number;
    outputPerMTok: number;
    currency: "USD" | "EUR";
  };
}

export interface RouterHandlerDeps {
  postChat: (endpoint: URL, body: string, bearerSecret?: string) => Promise<Response>;
  audit: Pick<AuditStore, "recordRouting">;
  resolveSecret: (ref: string) => Promise<string | undefined>;
}

function backendsForRuleUse(use: string | string[]): string[] {
  return Array.isArray(use) ? use : [use];
}

function ruleUseForMatch(
  routerConfig: NonNullable<ModelRouter>,
  matchedRule: number | undefined,
): string[] {
  if (matchedRule === undefined) return [];
  const rule = routerConfig.rules?.[matchedRule];
  if (rule === undefined) return [];
  return backendsForRuleUse(rule.use);
}

export function resolveModelRouterBackends(
  backends: NonNullable<ModelRouter>["backends"],
): Record<string, ResolvedModelRouterBackend> {
  const resolved: Record<string, ResolvedModelRouterBackend> = {};
  if (backends === undefined) return resolved;

  for (const [name, backend] of Object.entries(backends)) {
    const chatEndpoint = resolveModelRouterChatEndpoint(backend.url);
    const entry: ResolvedModelRouterBackend = { name, chatEndpoint };
    if (backend.apiKey !== undefined) {
      entry.apiKey = backend.apiKey;
    }
    if (backend.model !== undefined) {
      entry.model = backend.model;
    }
    if (backend.pricing !== undefined) {
      entry.pricing = backend.pricing;
    }
    resolved[name] = entry;
  }
  return resolved;
}

function backendChain(
  routerConfig: NonNullable<ModelRouter>,
  backend: string,
  matchedRule: number | undefined,
): string[] {
  const fromRule = ruleUseForMatch(routerConfig, matchedRule);
  if (fromRule.length > 0) return fromRule;
  return [backend];
}

export function createRouterHandler(
  routerConfig: NonNullable<ModelRouter>,
  resolvedBackends: Record<string, ResolvedModelRouterBackend>,
  deps: RouterHandlerDeps,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);

    if (url.pathname !== "/v1/chat/completions") {
      return new Response(JSON.stringify({ error: "Not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (request.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { "Content-Type": "application/json" },
      });
    }

    const spanStarted = Date.now();
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return new Response(JSON.stringify({ error: "Invalid JSON" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const model = extractModelFromBody(body);
    const stream = extractStreamFlag(body);
    const signals = buildSignals(body);
    const result = selectBackend(routerConfig, signals);

    const reject = (rejectedReason: string, status: number, message: string, backendName = "none"): Response => {
      recordRoutingRejection(deps.audit, {
        spanStarted,
        model,
        signals,
        result,
        rejectedReason,
        backendName,
      });
      return new Response(JSON.stringify({ error: message }), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    };

    if (result.backend === null) {
      return reject("no_match", 503, "No matching backend for request");
    }

    const chain = backendChain(routerConfig, result.backend, result.matchedRule);
    const walkResult = await walkBackendChain({
      spanStarted,
      model,
      stream,
      body,
      signals,
      result,
      audit: deps.audit,
      postChat: deps.postChat,
      resolveSecret: deps.resolveSecret,
    }, resolvedBackends, {
      chain,
      index: 0,
      tried: [],
      lastError: "Backend error",
    });

    if (walkResult.response !== null) {
      return walkResult.response;
    }

    return reject(
      "backend_error",
      502,
      walkResult.lastError,
      chain[chain.length - 1] ?? "none",
    );
  };
}