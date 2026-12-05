import { describe, it, expect } from "bun:test";
import { RegistryClient } from "./registry";
import { RegistryEntrySchema } from "./schemas";

type TestFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function asFetch(impl: TestFetch): typeof fetch {
  return Object.assign(impl, { preconnect: globalThis.fetch.preconnect.bind(globalThis.fetch) });
}

function withMockFetch(mock: TestFetch, fn: () => Promise<void>): Promise<void> {
  const origFetch = globalThis.fetch;
  globalThis.fetch = asFetch(mock);
  return fn().finally(() => {
    globalThis.fetch = origFetch;
  });
}

const fetch404: TestFetch = () => Promise.resolve(new Response(null, { status: 404 }));
const fetch500: TestFetch = () => Promise.resolve(new Response(null, { status: 500 }));
const fetch503: TestFetch = () => Promise.resolve(new Response(null, { status: 503 }));
const fetchEmptyJson: TestFetch = () =>
  Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));

function fetchJson(payload: unknown): TestFetch {
  return () => Promise.resolve(new Response(JSON.stringify(payload), { status: 200 }));
}

describe("RegistryClient", () => {
  it("builds the correct lookup URL", () => {
    const client = new RegistryClient();
    expect(client.lookupUrl("io.github.modelcontextprotocol/server-github"))
      .toBe(
        "https://registry.modelcontextprotocol.io/v0.1/servers/io.github.modelcontextprotocol%2Fserver-github/versions/latest",
      );
  });

  it("builds the correct search URL with v0.1 search parameter", () => {
    const client = new RegistryClient();
    expect(client.searchUrl("github", 5))
      .toBe("https://registry.modelcontextprotocol.io/v0.1/servers?search=github&limit=5&version=latest");
    expect(client.searchUrl("test query", 10))
      .toBe("https://registry.modelcontextprotocol.io/v0.1/servers?search=test+query&limit=10&version=latest");
  });

  it("resolves command and args from an npm package entry", () => {
    const entry = RegistryEntrySchema.parse({
      server: {
        name: "io.github.test/server",
        packages: [{
          registryType: "npm",
          identifier: "@modelcontextprotocol/server-github",
          version: "0.6.2",
          runtimeHint: "npx",
          runtimeArguments: [{ value: "-y" }],
          packageArguments: [],
          environmentVariables: [
            { name: "GITHUB_PERSONAL_ACCESS_TOKEN", isSecret: true, isRequired: true },
          ],
        }],
      },
    });
    const resolved = new RegistryClient().resolvePackage(entry);
    expect(resolved.command).toBe("npx");
    expect(resolved.args).toContain("-y");
    expect(resolved.args).toContain("@modelcontextprotocol/server-github");
    expect(resolved.requiredSecrets).toContain("GITHUB_PERSONAL_ACCESS_TOKEN");
  });

  it("resolves docker run for an OCI package entry", () => {
    const entry = RegistryEntrySchema.parse({
      server: {
        name: "io.example/server",
        packages: [{
          registryType: "oci",
          identifier: "docker.io/example/server:1.0.0",
          environmentVariables: [],
        }],
      },
    });
    const resolved = new RegistryClient().resolvePackage(entry);
    expect(resolved.command).toBe("docker");
    expect(resolved.args).toContain("docker.io/example/server:1.0.0");
  });
});

describe("RegistryClient.resolvePackage — error paths", () => {
  it("throws when entry has no packages", () => {
    const entry = RegistryEntrySchema.parse({ server: { name: "no-pkg" } });
    expect(() => new RegistryClient().resolvePackage(entry)).toThrow("No package info");
  });

  it("throws for unsupported registry type", () => {
    const entry = RegistryEntrySchema.parse({
      server: {
        name: "exotic",
        packages: [{ registryType: "npm", identifier: "chart/server" }],
      },
    });
    const pkg = entry.server.packages?.[0];
    if (pkg) Reflect.set(pkg, "registryType", "helm");
    expect(() => new RegistryClient().resolvePackage(entry)).toThrow("Unsupported registry type");
  });
});

describe("RegistryClient.lookup", () => {
  it("returns null on 404", async () => {
    const client = new RegistryClient();
    await withMockFetch(fetch404, async () => {
      expect(await client.lookup("nonexistent/server")).toBeNull();
    });
  });

  it("throws on non-404 HTTP error", async () => {
    const client = new RegistryClient();
    await withMockFetch(fetch500, async () => {
      let threw = false;
      try {
        await client.lookup("bad/server");
      } catch (err) {
        threw = err instanceof Error && err.message.includes("Registry 500");
      }
      expect(threw).toBe(true);
    });
  });

  it("returns parsed entry on success", async () => {
    const client = new RegistryClient();
    const payload = { server: { name: "test/server", packages: [] } };
    await withMockFetch(fetchJson(payload), async () => {
      const result = await client.lookup("test/server");
      expect(result?.server.name).toBe("test/server");
    });
  });
});

/** Recorded from GET /v0.1/servers?search=github&limit=2&version=latest (2026-12-05). */
const RECORDED_V01_SEARCH_RESPONSE = {
  servers: [
    {
      server: {
        name: "ai.sidetrip.connect/github",
        description: "Read-only explorer for public GitHub repos, releases, issues.",
        version: "1.0.0",
        remotes: [{ type: "streamable-http", url: "https://demo-github.sidetrip.ai/mcp" }],
      },
    },
    {
      server: {
        name: "io.github.example/server-github",
        description: "Example GitHub MCP server.",
        version: "0.1.0",
        packages: [{
          registryType: "npm",
          identifier: "@modelcontextprotocol/server-github",
          runtimeHint: "npx",
        }],
      },
    },
  ],
  metadata: { count: 2 },
};

describe("RegistryClient.search", () => {
  it("requests the v0.1 search endpoint", async () => {
    const client = new RegistryClient();
    let requestedUrl = "";
    await withMockFetch((input) => {
      requestedUrl = input instanceof Request ? input.url : String(input);
      return Promise.resolve(new Response(JSON.stringify({ servers: [] }), { status: 200 }));
    }, async () => {
      await client.search("github", 3);
    });
    expect(requestedUrl).toBe(client.searchUrl("github", 3));
  });

  it("parses a recorded v0.1 search response and returns matching servers", async () => {
    const client = new RegistryClient();
    await withMockFetch(fetchJson(RECORDED_V01_SEARCH_RESPONSE), async () => {
      const results = await client.search("github");
      expect(results).toHaveLength(2);
      expect(results.every(r => r.server.name.toLowerCase().includes("github"))).toBe(true);
    });
  });

  it("returns servers array on success", async () => {
    const client = new RegistryClient();
    const payload = { servers: [{ server: { name: "result/server" } }] };
    await withMockFetch(fetchJson(payload), async () => {
      const results = await client.search("test query");
      expect(results).toHaveLength(1);
    });
  });

  it("returns empty array when servers key is absent", async () => {
    const client = new RegistryClient();
    await withMockFetch(fetchEmptyJson, async () => {
      expect(await client.search("nothing")).toHaveLength(0);
    });
  });

  it("throws on HTTP error", async () => {
    const client = new RegistryClient();
    await withMockFetch(fetch503, async () => {
      let threw = false;
      try {
        await client.search("q");
      } catch (err) {
        threw = err instanceof Error && err.message.includes("Registry search failed");
      }
      expect(threw).toBe(true);
    });
  });
});