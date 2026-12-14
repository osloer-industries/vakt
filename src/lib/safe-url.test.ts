import { describe, it, expect } from "bun:test";
import {
  buildModelRouterChatCompletionsUrl,
  parseModelRouterBaseUrl,
  resolveRemoteResourceTarget,
} from "./safe-url";

describe("parseModelRouterBaseUrl", () => {
  it("accepts https and loopback http backends", () => {
    const https = parseModelRouterBaseUrl("https://api.mistral.ai/v1");
    expect(https.origin).toBe("https://api.mistral.ai");
    expect(https.pathname).toBe("/v1");

    const local = parseModelRouterBaseUrl("http://localhost:8000/v1");
    expect(local.href).toBe("http://localhost:8000/v1");
    expect(() => parseModelRouterBaseUrl("http://example.com/v1")).toThrow();
  });
});

describe("buildModelRouterChatCompletionsUrl", () => {
  it("keeps versioned base path segments", () => {
    const base = parseModelRouterBaseUrl("https://api.mistral.ai/v1");
    const endpoint = buildModelRouterChatCompletionsUrl(base);
    expect(endpoint.pathname).toBe("/v1/chat/completions");
  });
});

describe("resolveRemoteResourceTarget", () => {
  it("maps github repos to raw.githubusercontent.com", () => {
    const target = resolveRemoteResourceTarget("https://github.com/acme/skills", "policy.json");
    expect(target.kind).toBe("https");
    if (target.kind === "https") {
      expect(target.url.hostname).toBe("raw.githubusercontent.com");
      expect(target.url.pathname).toBe("/acme/skills/main/policy.json");
    }
  });
});