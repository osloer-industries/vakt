import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildServerEntry } from "./add-server";
import { createTestTempDir, removeTestTempDir } from "../lib/test-temp";

describe("buildServerEntry", () => {
  test("builds a stdio server entry with global: false by default", () => {
    const entry = buildServerEntry({ command: "npx", args: ["my-server"], global: false });
    expect(entry).toEqual({ command: "npx", args: ["my-server"], global: false });
  });

  test("builds a stdio server entry with global: true when specified", () => {
    const entry = buildServerEntry({ command: "npx", args: ["my-server"], global: true });
    expect(entry).toEqual({ command: "npx", args: ["my-server"], global: true });
  });

  test("omits args when empty", () => {
    const entry = buildServerEntry({ command: "my-cmd", args: [], global: false });
    expect(entry).not.toHaveProperty("args");
    expect(entry.global).toBe(false);
  });

  test("builds an HTTP server entry with global: false by default", () => {
    const entry = buildServerEntry({ transport: "http", url: "https://example.com/mcp", global: false });
    expect(entry).toEqual({ transport: "http", url: "https://example.com/mcp", global: false });
  });

  test("builds an HTTP server entry with global: true when specified", () => {
    const entry = buildServerEntry({ transport: "http", url: "https://example.com/mcp", global: true });
    expect(entry).toEqual({ transport: "http", url: "https://example.com/mcp", global: true });
  });
});

describe("add-server writes global field to mcp-config.json", () => {
  let tmp: string;
  let agentsDir: string;
  let mcpPath: string;

  beforeEach(async () => {
    tmp = createTestTempDir("vakt-add-server-test-");
    agentsDir = join(tmp, ".agents");
    mcpPath = join(agentsDir, "mcp-config.json");
    mkdirSync(agentsDir, { recursive: true });
    await Bun.write(mcpPath, "{}");
  });

  afterEach(() => removeTestTempDir(tmp));

  test("written stdio entry has global: true when flag passed", async () => {
    const { addServerToConfig } = await import("./add-server");
    await addServerToConfig(agentsDir, "my-server", { command: "npx", args: ["srv"], global: true });
    const config: unknown = JSON.parse(readFileSync(mcpPath, "utf-8"));
    expect(config).toMatchObject({ "my-server": { global: true } });
  });

  test("written stdio entry has global: false when flag not passed", async () => {
    const { addServerToConfig } = await import("./add-server");
    await addServerToConfig(agentsDir, "my-server", { command: "npx", args: ["srv"], global: false });
    const config: unknown = JSON.parse(readFileSync(mcpPath, "utf-8"));
    expect(config).toMatchObject({ "my-server": { global: false } });
  });

  test("written http entry has global: true when flag passed", async () => {
    const { addServerToConfig } = await import("./add-server");
    await addServerToConfig(agentsDir, "my-http", { transport: "http", url: "https://example.com", global: true });
    const config: unknown = JSON.parse(readFileSync(mcpPath, "utf-8"));
    expect(config).toMatchObject({ "my-http": { global: true } });
  });
});