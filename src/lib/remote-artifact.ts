import { join } from "node:path";
import { type RemoteConfig, type RemoteResourceTarget } from "./schemas";
import { resolveRemoteResourceTarget } from "./safe-url";
import { fetchHttpsResource } from "./outbound-http";
import { readLocalRemoteArtifact } from "./remote-artifact-local";

async function fetchHttpsArtifactBody(target: RemoteResourceTarget & { kind: "https" }, token?: string): Promise<string | null> {
  return fetchHttpsResource(target.url, token);
}

async function fetchFileArtifactBody(target: RemoteResourceTarget & { kind: "file" }): Promise<string | null> {
  return readLocalRemoteArtifact(target.path);
}

async function loadRemoteArtifactBody(base: string, filename: string, token?: string): Promise<string | null> {
  const target = resolveRemoteResourceTarget(base, filename);
  if (target.kind === "https") {
    return fetchHttpsArtifactBody(target, token);
  }
  return fetchFileArtifactBody(target);
}

async function fetchAndWrite(base: string, filename: string, token: string | undefined, outPath: string): Promise<boolean> {
  const body = await loadRemoteArtifactBody(base, filename, token);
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