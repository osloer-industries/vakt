import { describe, it, expect, afterEach } from "bun:test";
import {
  buildRouteSpanAttributes,
  resolveOtelRuntimeConfig,
  ROUTE_SPAN_ATTRIBUTE_ALLOWLIST,
} from "./otel";

describe("resolveOtelRuntimeConfig", () => {
  const savedLangfusePublic = process.env["LANGFUSE_PUBLIC_KEY"];
  const savedLangfuseSecret = process.env["LANGFUSE_SECRET_KEY"];
  const savedLangfuseBase = process.env["LANGFUSE_BASE_URL"];

  afterEach(() => {
    if (savedLangfusePublic === undefined) delete process.env["LANGFUSE_PUBLIC_KEY"];
    else process.env["LANGFUSE_PUBLIC_KEY"] = savedLangfusePublic;
    if (savedLangfuseSecret === undefined) delete process.env["LANGFUSE_SECRET_KEY"];
    else process.env["LANGFUSE_SECRET_KEY"] = savedLangfuseSecret;
    if (savedLangfuseBase === undefined) delete process.env["LANGFUSE_BASE_URL"];
    else process.env["LANGFUSE_BASE_URL"] = savedLangfuseBase;
  });

  it("returns null when disabled", () => {
    expect(resolveOtelRuntimeConfig({ enabled: false, protocol: "grpc" })).toBeNull();
  });

  it("derives Langfuse EU HTTP endpoint from env when endpoint omitted", () => {
    process.env["LANGFUSE_PUBLIC_KEY"] = "pk";
    process.env["LANGFUSE_SECRET_KEY"] = "sk";
    delete process.env["LANGFUSE_BASE_URL"];

    const cfg = resolveOtelRuntimeConfig({ enabled: true, protocol: "grpc" });
    expect(cfg?.endpoint).toBe("https://cloud.langfuse.com/api/public/otel");
    expect(cfg?.protocol).toBe("http/protobuf");
    expect(cfg?.headers["Authorization"]?.startsWith("Basic ")).toBe(true);
  });

  it("keeps explicit endpoint when Langfuse env is set", () => {
    process.env["LANGFUSE_PUBLIC_KEY"] = "pk";
    process.env["LANGFUSE_SECRET_KEY"] = "sk";

    const cfg = resolveOtelRuntimeConfig({
      enabled: true,
      protocol: "grpc",
      endpoint: "http://localhost:4317",
    });
    expect(cfg?.endpoint).toBe("http://localhost:4317");
    expect(cfg?.protocol).toBe("grpc");
  });
});

describe("buildRouteSpanAttributes", () => {
  it("only uses allowlisted GenAI keys and omits usage when absent", () => {
    const attrs = buildRouteSpanAttributes({
      startedAt: 0,
      endedAt: 1,
      ok: true,
      providerName: "mistral",
      model: "mistral-small",
      backend: "mistral",
    });
    const keys = Object.keys(attrs).toSorted();
    const allowlist: readonly string[] = ROUTE_SPAN_ATTRIBUTE_ALLOWLIST;
    for (const key of keys) {
      expect(allowlist).toContain(key);
    }
    expect(attrs["gen_ai.usage.input_tokens"]).toBeUndefined();
  });
});