import { join } from "node:path";
import { type RemoteConfig } from "./schemas";
import { resolveRemoteArtifactTarget } from "./safe-url";
import { fetchHttpsDocument } from "./outbound-http";
import { readLocalRemoteArtifact } from "./remote-artifact-local";

async function loadRemoteArtifactBody(remoteCfg: RemoteConfig, filename: string, token?: string): Promise<string | null> {
  const target = resolveRemoteArtifactTarget(remoteCfg.pullBase, filename);
  if (target.kind === "https") {
    return fetchHttpsDocument(target.fetch, token);
  }
  return readLocalRemoteArtifact(target.path);
}

async function fetchAndWrite(remoteCfg: RemoteConfig, filename: string, token: string | undefined, outPath: string): Promise<boolean> {
  const body = await loadRemoteArtifactBody(remoteCfg, filename, token);
  if (body === null) return false;
  await Bun.write(outPath, body);
  return true;
}

export async function fetchRemotePolicy(remoteCfg: RemoteConfig, agentsDir: string, token?: string): Promise<string | null> {
  const out = join(agentsDir, "policy.remote.json");
  const ok = await fetchAndWrite(remoteCfg, "policy.json", token, out);
  return ok ? out : null;
}

export async function fetchRemoteMcpConfig(remoteCfg: RemoteConfig, agentsDir: string, token?: string): Promise<string | null> {
  const out = join(agentsDir, "mcp-config.remote.json");
  const ok = await fetchAndWrite(remoteCfg, "mcp-config.json", token, out);
  return ok ? out : null;
}

export async function fetchRemoteSkillsManifest(remoteCfg: RemoteConfig, agentsDir: string, token?: string): Promise<string | null> {
  const out = join(agentsDir, "skills", "remote-index.json");
  const ok = await fetchAndWrite(remoteCfg, "skills/index.json", token, out);
  return ok ? out : null;
}