import { join } from "node:path";
import { existsSync } from "node:fs";
import { type RemoteConfig } from "./schemas";
import { isRecord, parseJsonUnknown } from "./type-guards";
import { assertSafePath } from "./safe-input";
import {
  authorizationHeaderFromTokenSpec,
  bearerAuthorizationHeader,
  rebuildHttpsUrl,
  resolveRemoteResourceTarget,
} from "./safe-url";

async function readLocalRemoteFile(path: string): Promise<string | null> {
  assertSafePath(path);
  try {
    return await Bun.file(path).text();
  } catch {
    return null;
  }
}

/** Fetch bytes over HTTPS using a rebuilt canonical URL (not raw config strings). */
export async function fetchHttpsResource(configuredUrl: string, tokenSpec?: string): Promise<string | null> {
  let endpoint: string;
  try {
    endpoint = rebuildHttpsUrl(configuredUrl);
  } catch {
    return null;
  }

  const headers: Record<string, string> = { "User-Agent": "vakt/1.0.0" };
  try {
    const authorization = authorizationHeaderFromTokenSpec(tokenSpec);
    if (authorization !== undefined) {
      headers["Authorization"] = authorization;
    }
  } catch {
    return null;
  }

  try {
    const resp = await fetch(endpoint, { headers, signal: AbortSignal.timeout(15000) });
    if (!resp.ok) return null;
    return await resp.text();
  } catch {
    return null;
  }
}

/** POST JSON to a validated https endpoint (model-router proxy). */
export async function postHttpsJson(
  configuredBaseUrl: string,
  jsonBody: string,
  bearerSecret?: string,
): Promise<Response> {
  let endpoint: string;
  try {
    endpoint = new URL("chat/completions", rebuildHttpsUrl(configuredBaseUrl)).href;
  } catch {
    throw new Error("Invalid backend URL");
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (bearerSecret !== undefined) {
    headers["Authorization"] = bearerAuthorizationHeader(bearerSecret);
  }

  return fetch(endpoint, {
    method: "POST",
    headers,
    body: jsonBody,
    signal: AbortSignal.timeout(60_000),
  });
}

async function fetchRemoteBody(base: string, filename: string, token?: string): Promise<string | null> {
  const target = resolveRemoteResourceTarget(base, filename);
  if (target.kind === "file") {
    return readLocalRemoteFile(target.path);
  }
  return fetchHttpsResource(target.url, token);
}

async function fetchAndWrite(base: string, filename: string, token: string | undefined, outPath: string): Promise<boolean> {
  const body = await fetchRemoteBody(base, filename, token);
  if (body === null) return false;
  await Bun.write(outPath, body);
  return true;
}

export async function fetchRemotePolicy(remoteCfg: RemoteConfig, agentsDir: string, token?: string): Promise<string | null> {
  const out = join(agentsDir, "policy.remote.json");
  const ok = await fetchAndWrite(remoteCfg.url, "policy.json", token, out);
  return ok ? out : null;
}

export async function fetchRemoteMcpConfig(remoteCfg: RemoteConfig, agentsDir: string, token?: string): Promise<string | null> {
  const out = join(agentsDir, "mcp-config.remote.json");
  const ok = await fetchAndWrite(remoteCfg.url, "mcp-config.json", token, out);
  return ok ? out : null;
}

export async function fetchRemoteSkillsManifest(remoteCfg: RemoteConfig, agentsDir: string, token?: string): Promise<string | null> {
  const out = join(agentsDir, "skills", "remote-index.json");
  const ok = await fetchAndWrite(remoteCfg.url, "skills/index.json", token, out);
  return ok ? out : null;
}

// Merge mcp-config.remote.json into mcp-config.json
// Remote entries are tagged with _source: "remote"
export async function mergeRemoteMcp(
  agentsDir: string,
  dryRun = false
): Promise<Record<string, "added" | "updated" | "unchanged">> {
  const localPath = join(agentsDir, "mcp-config.json");
  const remotePath = join(agentsDir, "mcp-config.remote.json");
  if (!existsSync(remotePath)) return {};

  const remoteParsed = parseJsonUnknown(await Bun.file(remotePath).text());
  const localParsed = parseJsonUnknown(await Bun.file(localPath).text());
  const remoteRaw = isRecord(remoteParsed) ? remoteParsed : {};
  const localRaw = isRecord(localParsed) ? localParsed : {};

  const changes: Record<string, "added" | "updated" | "unchanged"> = {};
  for (const [name, cfg] of Object.entries(remoteRaw)) {
    const base = isRecord(cfg) ? cfg : {};
    const tagged = { ...base, _source: "remote" };
    if (name in localRaw) {
      changes[name] = JSON.stringify(localRaw[name]) === JSON.stringify(tagged) ? "unchanged" : "updated";
    } else {
      changes[name] = "added";
    }
    localRaw[name] = tagged;
  }

  if (!dryRun) {
    await Bun.write(localPath, JSON.stringify(localRaw, null, 2) + "\n");
  }
  return changes;
}