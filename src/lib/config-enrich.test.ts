import { describe, it, expect } from "bun:test";
import { enrichAgentConfig } from "./config-enrich";

describe("enrichAgentConfig", () => {
  it("adds pullBase for github remote URLs", () => {
    const cfg = enrichAgentConfig({
      remote: { url: "https://github.com/acme/agent-config", autoSync: false },
    });
    expect(cfg.remote?.pullBase.kind).toBe("github");
  });

  it("resolves skills registry index from env", () => {
    process.env.VAKT_TEST_REGISTRY_URL = "https://example.com/skills-index.json";
    try {
      const cfg = enrichAgentConfig({
        skills: { registry: { url: "env:VAKT_TEST_REGISTRY_URL" } },
      });
      expect(cfg.skills?.registry?.indexUrl.hostname).toBe("example.com");
    } finally {
      delete process.env.VAKT_TEST_REGISTRY_URL;
    }
  });
});