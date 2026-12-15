import { describe, it, expect } from "bun:test";
import {
  buildModelRouterChatCompletionsUrl,
  parseModelRouterBaseUrl,
  parseRemotePullBase,
  resolveRemoteArtifactTarget,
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

describe("parseRemotePullBase", () => {
  it("accepts github repo URLs and github: shorthand", () => {
    expect(parseRemotePullBase("https://github.com/acme/skills").kind).toBe("github");
    const shorthand = parseRemotePullBase("github:acme/skills");
    expect(shorthand.kind).toBe("github");
    if (shorthand.kind === "github") {
      expect(shorthand.slug).toBe("acme/skills");
    }
    expect(() => parseRemotePullBase("https://cdn.example.com/base")).toThrow(/env:VAR_NAME/);
  });
});

describe("resolveRemoteArtifactTarget", () => {
  it("maps github pull bases to github-raw fetch plans", () => {
    const pullBase = parseRemotePullBase("https://github.com/acme/skills");
    const target = resolveRemoteArtifactTarget(pullBase, "policy.json");
    expect(target.kind).toBe("https");
    if (target.kind === "https") {
      expect(target.fetch.kind).toBe("github-raw");
      if (target.fetch.kind === "github-raw") {
        expect(target.fetch.slug).toBe("acme/skills");
        expect(target.fetch.artifact).toBe("policy.json");
      }
    }
  });
});