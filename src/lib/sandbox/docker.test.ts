import { describe, it, expect, beforeEach, afterAll } from "bun:test";
import type { SandboxHandle } from "../sandbox";
import { expectAt, expectDefined } from "../test-assert";

const mockResponses: Array<{ ok: boolean; body: unknown; status?: number }> = [];

const originalFetch = globalThis.fetch;

function pushMock(body: unknown, ok = true, status = 200) {
  mockResponses.push({ ok, body, status });
}

function dequeueMockResponse(): Response {
  const resp = mockResponses.shift();
  if (!resp) throw new Error("Unexpected fetch call");
  const status = resp.status ?? 200;
  if (resp.body instanceof ArrayBuffer) {
    return new Response(resp.body, { status });
  }
  return new Response(JSON.stringify(resp.body), { status });
}

type TestFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseFetchJsonBody(body: RequestInit["body"]): unknown {
  if (typeof body !== "string") return undefined;
  return JSON.parse(body);
}

function hostConfigFromCreateBody(body: unknown): Record<string, unknown> | undefined {
  if (!isRecord(body) || !("HostConfig" in body)) return undefined;
  const hc = body.HostConfig;
  if (!isRecord(hc)) return undefined;
  return hc;
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") {
    return input;
  }
  return input instanceof URL ? input.href : input.url;
}

function asFetch(impl: TestFetch): typeof fetch {
  return Object.assign(impl, { preconnect: globalThis.fetch.preconnect.bind(globalThis.fetch) });
}

const queuedMockFetch: TestFetch = () => Promise.resolve(dequeueMockResponse());

beforeEach(() => {
  mockResponses.length = 0;
  globalThis.fetch = asFetch(queuedMockFetch);
});

afterAll(() => { globalThis.fetch = originalFetch; });

import { DockerSandboxProvider } from "../sandbox/docker";

describe("DockerSandboxProvider", () => {
  let provider: DockerSandboxProvider;

  beforeEach(() => {
    provider = new DockerSandboxProvider({
      socket: "/var/run/docker.sock",
      image: "node:20-slim",
    });
  });

  it("create: pulls image then calls /containers/create and /containers/{id}/start", async () => {
    pushMock("");                            // POST /images/create (pull)
    pushMock({ Id: "c0ffeeabc1234" });     // POST /containers/create
    pushMock({});                           // POST /containers/{id}/start
    pushMock({ Id: "c0ffee567890a" });     // POST /exec (mkdir -p /workspace)
    pushMock(new ArrayBuffer(0));          // POST /exec/{id}/start
    pushMock({ ExitCode: 0 });             // GET  /exec/{id}/json

    const handle = await provider.create({ name: "test-agent" });

    expect(handle.id).toBe("c0ffeeabc1234");
    expect(handle.provider).toBe("docker");
  });

  it("create: sends hardened HostConfig on /containers/create", async () => {
    let createBody: unknown;
    const createMockFetch: TestFetch = (input, init) => {
      const url = requestUrl(input);
      if (url.includes("/images/create")) {
        return Promise.resolve(new Response("", { status: 200 }));
      }
      if (url.includes("/containers/create") && init?.method === "POST") {
        createBody = parseFetchJsonBody(init.body);
        return Promise.resolve(new Response(JSON.stringify({ Id: "c0ffeeabc1234" }), { status: 201 }));
      }
      if (url.includes("/start")) {
        return Promise.resolve(new Response("{}", { status: 204 }));
      }
      if (url.includes("/exec/") && url.includes("/start")) {
        return Promise.resolve(new Response(new ArrayBuffer(0), { status: 200 }));
      }
      if (url.includes("/exec/") && url.includes("/json")) {
        return Promise.resolve(new Response(JSON.stringify({ ExitCode: 0 }), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify({ Id: "c0ffee567890a" }), { status: 201 }));
    };
    globalThis.fetch = asFetch(createMockFetch);

    await provider.create({ repo: "/tmp/repo", workspaceMount: "ro" });

    const hostConfig = expectDefined(hostConfigFromCreateBody(createBody), "HostConfig");
    expect(isRecord(createBody) ? createBody.User : undefined).toBe("1000:1000");
    expect(hostConfig.CapDrop).toEqual(["ALL"]);
    expect(hostConfig.SecurityOpt).toEqual(["no-new-privileges:true"]);
    expect(hostConfig.ReadonlyRootfs).toBe(true);
    expect(hostConfig.PidsLimit).toBe(256);
    expect(hostConfig.Binds).toEqual(["/tmp/repo:/workspace:ro"]);
  });

  it("exec: creates exec instance and returns stdout", async () => {
    const handle: SandboxHandle = { id: "c0ffeeabc1234", provider: "docker" };

    // stdout frame: type=1, size=5, data="hello"
    const frame = new Uint8Array(8 + 5);
    frame[0] = 1; // stdout
    new DataView(frame.buffer).setUint32(4, 5, false);
    frame.set(new TextEncoder().encode("hello"), 8);

    const execMockFetch: TestFetch = (input) => {
      const url = requestUrl(input);
      if (url.includes("/exec/") && url.includes("/start")) {
        return Promise.resolve(new Response(frame.buffer));
      }
      if (url.includes("/exec/") && url.includes("/json")) {
        return Promise.resolve(new Response(JSON.stringify({ ExitCode: 0 }), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify({ Id: "c0ffee9abc123" }), { status: 200 }));
    };
    globalThis.fetch = asFetch(execMockFetch);

    const result = await provider.exec(handle, ["echo", "hello"]);
    expect(result.stdout).toBe("hello");
    expect(result.exitCode).toBe(0);
  });

  it("destroy: calls DELETE /containers/{id}?force=true", async () => {
    const handle: SandboxHandle = { id: "c0ffeeabc1234", provider: "docker" };
    let capturedMethod = "";
    let capturedUrl = "";
    const destroyMockFetch: TestFetch = (input, init) => {
      capturedUrl = requestUrl(input);
      capturedMethod = init?.method ?? "GET";
      return Promise.resolve(new Response("{}", { status: 200 }));
    };
    globalThis.fetch = asFetch(destroyMockFetch);
    await provider.destroy(handle);
    expect(capturedMethod).toBe("DELETE");
    expect(capturedUrl).toContain("/containers/c0ffeeabc1234?force=true");
  });

  it("list: filters by label", async () => {
    pushMock([{ Id: "c0ffeeabc1234", Labels: { "vakt.swarm-id": "s1" } }]);
    if (!provider.list) {
      throw new Error("provider.list is not defined");
    }
    const results = await provider.list({ labels: { "vakt.swarm-id": "s1" } });
    expect(results).toHaveLength(1);
    expect(expectAt(results, 0, "container").id).toBe("c0ffeeabc1234");
  });
});