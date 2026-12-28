import type { RoutingResult, RoutingSignals } from "./router";
import { recordRouteSpan } from "./otel";
import {
  computeUsageCost,
  teeSseForUsage,
  usageFromCompletionJson,
  type TokenUsage,
} from "./router-usage";
import type { ResolvedModelRouterBackend, RouterHandlerDeps } from "./router-server";
interface ChainContext {
  spanStarted: number;
  model: string;
  stream: boolean;
  body: unknown;
  signals: RoutingSignals;
  result: RoutingResult;
  audit: RouterHandlerDeps["audit"];
  postChat: RouterHandlerDeps["postChat"];
  resolveSecret: RouterHandlerDeps["resolveSecret"];
}

interface ChainState {
  chain: string[];
  index: number;
  tried: string[];
  lastError: string;
}

function forwardBodyForBackend(body: unknown, backend: ResolvedModelRouterBackend): string {
  if (backend.model === undefined) {
    return JSON.stringify(body);
  }
  if (typeof body === "object" && body !== null && !Array.isArray(body)) {
    return JSON.stringify({ ...body, model: backend.model });
  }
  return JSON.stringify(body);
}

function isRetryableBackendError(status: number): boolean {
  return status === 429 || status >= 500;
}

function emitRoutingSuccess(
  audit: RouterHandlerDeps["audit"],
  opts: {
    spanStarted: number;
    routingStart: number;
    backendName: string;
    model: string;
    signals: RoutingSignals;
    result: RoutingResult;
    fallbackFrom?: string;
    usage?: TokenUsage;
    pricing?: ResolvedModelRouterBackend["pricing"];
  },
): void {
  const endedAt = Date.now();
  const cost = computeUsageCost(opts.pricing, opts.usage);
  recordRouteSpan({
    startedAt: opts.spanStarted,
    endedAt,
    ok: true,
    providerName: opts.backendName,
    model: opts.model,
    backend: opts.backendName,
    ...(opts.result.matchedRule === undefined ? {} : { rule: opts.result.matchedRule }),
    ...(opts.fallbackFrom === undefined ? {} : { fallbackFrom: opts.fallbackFrom }),
    ...(opts.usage?.inputTokens === undefined ? {} : { inputTokens: opts.usage.inputTokens }),
    ...(opts.usage?.outputTokens === undefined ? {} : { outputTokens: opts.usage.outputTokens }),
    ...(cost === undefined ? {} : { cost }),
  });
  audit.recordRouting({
    backend: opts.backendName,
    promptTokens: opts.signals.promptTokens,
    toolCount: opts.signals.toolCount,
    hasCode: opts.signals.hasCode,
    hasMath: opts.signals.hasMath,
    latencyMs: endedAt - opts.routingStart,
    ...(opts.result.matchedRule === undefined ? {} : { matchedRule: opts.result.matchedRule }),
    ...(opts.fallbackFrom === undefined ? {} : { fallbackFrom: opts.fallbackFrom }),
    ...(opts.usage?.inputTokens === undefined ? {} : { inputTokens: opts.usage.inputTokens }),
    ...(opts.usage?.outputTokens === undefined ? {} : { outputTokens: opts.usage.outputTokens }),
  });
}

function recordBackendFailure(
  ctx: ChainContext,
  backendName: string,
  routingStart: number,
  fallbackFrom: string | undefined,
): void {
  const endedAt = Date.now();
  recordRouteSpan({
    startedAt: ctx.spanStarted,
    endedAt,
    ok: false,
    providerName: backendName,
    model: ctx.model,
    backend: backendName,
    ...(fallbackFrom === undefined ? {} : { fallbackFrom }),
    ...(ctx.result.matchedRule === undefined ? {} : { rule: ctx.result.matchedRule }),
  });
  ctx.audit.recordRouting({
    backend: backendName,
    promptTokens: ctx.signals.promptTokens,
    toolCount: ctx.signals.toolCount,
    hasCode: ctx.signals.hasCode,
    hasMath: ctx.signals.hasMath,
    latencyMs: endedAt - routingStart,
    ...(fallbackFrom === undefined ? {} : { fallbackFrom }),
    ...(ctx.result.matchedRule === undefined ? {} : { matchedRule: ctx.result.matchedRule }),
  });
}

interface BackendSuccessOpts {
  ctx: ChainContext;
  backend: ResolvedModelRouterBackend;
  backendName: string;
  routingStart: number;
  fallbackFrom: string | undefined;
  response: Response;
}

async function handleBackendSuccess(opts: BackendSuccessOpts): Promise<Response> {
  const { ctx, backend, backendName, routingStart, fallbackFrom, response } = opts;
  const responseHeaders: Record<string, string> = {
    "Content-Type": response.headers.get("Content-Type") ?? "application/json",
    "X-Vakt-Backend": backendName,
  };
  if (fallbackFrom !== undefined) {
    responseHeaders["X-Vakt-Fallback-From"] = fallbackFrom;
  }

  if (ctx.stream && response.body !== null) {
    const { stream: clientStream, usage: usagePromise } = teeSseForUsage(response.body);
    void usagePromise.then((usage) => {
      emitRoutingSuccess(ctx.audit, {
        spanStarted: ctx.spanStarted,
        routingStart,
        backendName,
        model: ctx.model,
        signals: ctx.signals,
        result: ctx.result,
        ...(fallbackFrom === undefined ? {} : { fallbackFrom }),
        ...(usage === undefined ? {} : { usage }),
        ...(backend.pricing === undefined ? {} : { pricing: backend.pricing }),
      });
    });
    return new Response(clientStream, { status: response.status, headers: responseHeaders });
  }

  const text = await response.text();
  let usage: TokenUsage | undefined;
  try {
    usage = usageFromCompletionJson(JSON.parse(text));
  } catch {
    usage = undefined;
  }
  emitRoutingSuccess(ctx.audit, {
    spanStarted: ctx.spanStarted,
    routingStart,
    backendName,
    model: ctx.model,
    signals: ctx.signals,
    result: ctx.result,
    ...(fallbackFrom === undefined ? {} : { fallbackFrom }),
    ...(usage === undefined ? {} : { usage }),
    ...(backend.pricing === undefined ? {} : { pricing: backend.pricing }),
  });
  return new Response(text, { status: response.status, headers: responseHeaders });
}

export interface ChainWalkResult {
  response: Response | null;
  lastError: string;
}

function nextChainState(state: ChainState, backendName: string, lastError: string): ChainState {
  return {
    chain: state.chain,
    index: state.index + 1,
    tried: [...state.tried, backendName],
    lastError,
  };
}

async function invokeConfiguredBackend(
  ctx: ChainContext,
  resolvedBackends: Record<string, ResolvedModelRouterBackend>,
  backend: ResolvedModelRouterBackend,
  backendName: string,
  state: ChainState,
): Promise<ChainWalkResult> {
  const routingStart = Date.now();
  const fallbackFrom = state.tried.length > 0 ? state.tried.join(",") : undefined;
  const hasMore = state.index < state.chain.length - 1;

  try {
    const payload = forwardBodyForBackend(ctx.body, backend);
    const bearer = backend.apiKey === undefined
      ? undefined
      : await ctx.resolveSecret(backend.apiKey);
    const response = await ctx.postChat(
      backend.chatEndpoint,
      payload,
      bearer === undefined || bearer === "" ? undefined : bearer,
    );

    if (!response.ok && isRetryableBackendError(response.status) && hasMore) {
      return walkBackendChain(ctx, resolvedBackends, nextChainState(state, backendName, `HTTP ${response.status}`));
    }

    if (!response.ok) {
      recordBackendFailure(ctx, backendName, routingStart, fallbackFrom);
      const errText = await response.text();
      return {
        response: new Response(
          errText.length > 0 ? errText : JSON.stringify({ error: state.lastError }),
          { status: response.status, headers: { "Content-Type": "application/json" } },
        ),
        lastError: state.lastError,
      };
    }

    return {
      response: await handleBackendSuccess({
        ctx,
        backend,
        backendName,
        routingStart,
        fallbackFrom,
        response,
      }),
      lastError: state.lastError,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (hasMore) {
      return walkBackendChain(ctx, resolvedBackends, nextChainState(state, backendName, message));
    }
    return { response: null, lastError: message };
  }
}

export async function walkBackendChain(
  ctx: ChainContext,
  resolvedBackends: Record<string, ResolvedModelRouterBackend>,
  state: ChainState,
): Promise<ChainWalkResult> {
  if (state.index >= state.chain.length) {
    return { response: null, lastError: state.lastError };
  }

  const backendName = state.chain[state.index];
  if (backendName === undefined) {
    return walkBackendChain(ctx, resolvedBackends, {
      chain: state.chain,
      index: state.index + 1,
      tried: state.tried,
      lastError: state.lastError,
    });
  }

  const backend = resolvedBackends[backendName];
  if (backend === undefined) {
    return walkBackendChain(
      ctx,
      resolvedBackends,
      nextChainState(state, backendName, `Backend '${backendName}' not configured`),
    );
  }

  return invokeConfiguredBackend(ctx, resolvedBackends, backend, backendName, state);
}

export function recordRoutingRejection(
  audit: RouterHandlerDeps["audit"],
  opts: {
    spanStarted: number;
    model: string;
    signals: RoutingSignals;
    result: RoutingResult;
    rejectedReason: string;
    backendName: string;
  },
): void {
  const endedAt = Date.now();
  recordRouteSpan({
    startedAt: opts.spanStarted,
    endedAt,
    ok: false,
    providerName: opts.backendName,
    model: opts.model,
    backend: opts.backendName,
    rejectedReason: opts.rejectedReason,
    ...(opts.result.matchedRule === undefined ? {} : { rule: opts.result.matchedRule }),
  });
  audit.recordRouting({
    backend: opts.backendName,
    promptTokens: opts.signals.promptTokens,
    toolCount: opts.signals.toolCount,
    hasCode: opts.signals.hasCode,
    hasMath: opts.signals.hasMath,
    latencyMs: endedAt - opts.spanStarted,
    rejectedReason: opts.rejectedReason,
    ...(opts.result.matchedRule === undefined ? {} : { matchedRule: opts.result.matchedRule }),
  });
}