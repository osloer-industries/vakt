import { trace, SpanStatusCode, type Tracer } from "@opentelemetry/api";
import type { OtelConfig } from "./schemas";
import { resolveSecretRefs } from "./secrets";

let tracer: Tracer | null = null;
let sdkShutdown: (() => Promise<void>) | null = null;

export interface ResolvedOtelRuntimeConfig {
  endpoint: string;
  protocol: "grpc" | "http/protobuf";
  headers: Record<string, string>;
}

const LANGFUSE_DEFAULT_BASE = "https://cloud.langfuse.com";

function langfuseBasicAuth(): string | undefined {
  const publicKey = process.env["LANGFUSE_PUBLIC_KEY"];
  const secretKey = process.env["LANGFUSE_SECRET_KEY"];
  if (publicKey === undefined || publicKey === "" || secretKey === undefined || secretKey === "") {
    return undefined;
  }
  return `Basic ${Buffer.from(`${publicKey}:${secretKey}`, "utf8").toString("base64")}`;
}

function applyLangfuseEnvDefaults(
  endpoint: string | undefined,
  protocol: "grpc" | "http/protobuf",
  headers: Record<string, string>,
): { endpoint: string | undefined; protocol: "grpc" | "http/protobuf"; headers: Record<string, string> } {
  const auth = langfuseBasicAuth();
  if (auth === undefined) {
    return { endpoint, protocol, headers };
  }

  const langfuseBase = (process.env["LANGFUSE_BASE_URL"] ?? LANGFUSE_DEFAULT_BASE).replace(/\/$/, "");
  const outHeaders = { ...headers };
  let outEndpoint = endpoint;
  let outProtocol = protocol;

  if (outEndpoint === undefined || outEndpoint === "") {
    outEndpoint = `${langfuseBase}/api/public/otel`;
    outProtocol = "http/protobuf";
  }

  if (outHeaders["Authorization"] === undefined && outHeaders["authorization"] === undefined) {
    outHeaders["Authorization"] = auth;
  }

  return { endpoint: outEndpoint, protocol: outProtocol, headers: outHeaders };
}

/** Merge file config with opt-in Langfuse env convenience (explicit otel.* wins for endpoint/protocol). */
export function resolveOtelRuntimeConfig(otel?: OtelConfig): ResolvedOtelRuntimeConfig | null {
  if (otel?.enabled === false) {
    return null;
  }

  const baseProtocol = otel?.protocol ?? "grpc";
  const headerSeed = otel?.headers === undefined ? {} : { ...otel.headers };
  const withLangfuse = applyLangfuseEnvDefaults(otel?.endpoint, baseProtocol, headerSeed);

  if (withLangfuse.endpoint === undefined || withLangfuse.endpoint === "") {
    return null;
  }

  return {
    endpoint: withLangfuse.endpoint,
    protocol: withLangfuse.protocol,
    headers: withLangfuse.headers,
  };
}

async function resolveOtelHeaders(headers: Record<string, string>): Promise<Record<string, string>> {
  const entries = Object.entries(headers);
  const resolvedPairs = await Promise.all(
    entries.map(async ([key, value]) => {
      const { resolved: resolvedValue, missing } = await resolveSecretRefs(value);
      if (missing.length > 0) {
        throw new Error(`OTel header ${key}: missing secret ref(s): ${missing.join(", ")}`);
      }
      return [key, resolvedValue] as const;
    }),
  );
  return Object.fromEntries(resolvedPairs);
}

/**
 * Call once at process start.
 * When a backend is resolved, the OTel SDK exports spans; otherwise spans are discarded.
 */
export async function initOtel(otel?: OtelConfig): Promise<void> {
  if (tracer) return;

  const runtime = resolveOtelRuntimeConfig(otel);

  if (runtime !== null) {
    const headerMap = Object.keys(runtime.headers).length > 0
      ? await resolveOtelHeaders(runtime.headers)
      : {};

    const { NodeSDK } = await import("@opentelemetry/sdk-node");

    if (runtime.protocol === "http/protobuf") {
      const { OTLPTraceExporter } = await import("@opentelemetry/exporter-trace-otlp-http");
      const exporter = new OTLPTraceExporter({
        url: runtime.endpoint,
        ...(Object.keys(headerMap).length > 0 ? { headers: headerMap } : {}),
      });
      const sdk = new NodeSDK({ serviceName: "vakt", traceExporter: exporter });
      sdk.start();
      sdkShutdown = () => sdk.shutdown();
    } else {
      const { OTLPTraceExporter } = await import("@opentelemetry/exporter-trace-otlp-grpc");
      const exporter = new OTLPTraceExporter({ url: runtime.endpoint });
      const sdk = new NodeSDK({ serviceName: "vakt", traceExporter: exporter });
      sdk.start();
      sdkShutdown = () => sdk.shutdown();
    }
  }

  tracer = trace.getTracer("vakt");
}

export interface ToolCallSpanOpts {
  serverName:   string;
  toolName:     string;
  runtime:      string;
  policyResult: string;
  policyRule?:  string;
  provider:     string;
  sessionId:    string;
  startedAt:    number;
  endedAt:      number;
  ok:           boolean;
  errorCode?:   string;
}

/** Emit one span per tool call. No-op if initOtel has not been called. */
export function recordToolCallSpan(opts: ToolCallSpanOpts): void {
  if (!tracer) return;

  const span = tracer.startSpan("vakt.tool_call", {
    startTime: opts.startedAt,
    attributes: {
      "vakt.server":   opts.serverName,
      "vakt.tool":     opts.toolName,
      "vakt.runtime":  opts.runtime,
      "vakt.policy":   opts.policyResult,
      "vakt.session":  opts.sessionId,
      "vakt.provider": opts.provider,
      ...(opts.policyRule ? { "vakt.policy.rule": opts.policyRule } : {}),
    },
  });

  if (!opts.ok) {
    span.setStatus({
      code: SpanStatusCode.ERROR,
      ...(opts.errorCode === undefined ? {} : { message: opts.errorCode }),
    });
  }
  span.end(opts.endedAt);
}

export interface RouteSpanOpts {
  startedAt:       number;
  endedAt:         number;
  ok:              boolean;
  providerName:    string;
  model:           string;
  backend:         string;
  inputTokens?:    number;
  outputTokens?:   number;
  cost?:           number;
  rule?:           number;
  fallbackFrom?:   string;
  rejectedReason?: string;
}

/** Attribute keys allowed on router GenAI spans (metadata only — no prompt/content). */
export const ROUTE_SPAN_ATTRIBUTE_ALLOWLIST = [
  "gen_ai.operation.name",
  "gen_ai.provider.name",
  "gen_ai.request.model",
  "gen_ai.usage.input_tokens",
  "gen_ai.usage.output_tokens",
  "gen_ai.usage.cost",
  "vakt.route.rule",
  "vakt.route.backend",
  "vakt.route.fallback_from",
  "vakt.route.rejected_reason",
] as const;

/** Build GenAI / vakt.route attributes (metadata only — no prompt or completion content). */
export function buildRouteSpanAttributes(opts: RouteSpanOpts): Record<string, string | number> {
  const attributes: Record<string, string | number> = {
    "gen_ai.operation.name": "chat",
    "gen_ai.provider.name": opts.providerName,
    "gen_ai.request.model": opts.model,
    "vakt.route.backend": opts.backend,
  };

  if (opts.rule !== undefined) {
    attributes["vakt.route.rule"] = opts.rule;
  }
  if (opts.fallbackFrom !== undefined && opts.fallbackFrom !== "") {
    attributes["vakt.route.fallback_from"] = opts.fallbackFrom;
  }
  if (opts.rejectedReason !== undefined && opts.rejectedReason !== "") {
    attributes["vakt.route.rejected_reason"] = opts.rejectedReason;
  }
  if (opts.inputTokens !== undefined) {
    attributes["gen_ai.usage.input_tokens"] = opts.inputTokens;
  }
  if (opts.outputTokens !== undefined) {
    attributes["gen_ai.usage.output_tokens"] = opts.outputTokens;
  }
  if (opts.cost !== undefined) {
    attributes["gen_ai.usage.cost"] = opts.cost;
  }
  return attributes;
}

/** Emit one metadata-only span per routed chat completion. */
export function recordRouteSpan(opts: RouteSpanOpts): void {
  if (!tracer) return;

  const attributes = buildRouteSpanAttributes(opts);

  const span = tracer.startSpan("vakt.route", {
    startTime: opts.startedAt,
    attributes,
  });

  if (!opts.ok) {
    span.setStatus({ code: SpanStatusCode.ERROR });
  }
  span.end(opts.endedAt);
}

export async function shutdownOtel(): Promise<void> {
  if (sdkShutdown) await sdkShutdown();
  sdkShutdown = null;
}

/** Test-only: reset module state so initOtel can run again. */
export async function resetOtelForTests(): Promise<void> {
  await shutdownOtel();
  tracer = null;
}