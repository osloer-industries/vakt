import {
  AgentConfigSchema,
  type AgentConfig,
  type RemoteConfig,
  type RemoteConfigFields,
  type SkillsRegistryConfig,
  type SkillsRegistryConfigFields,
} from "./schemas";
import { parseRemotePullBase, resolveSkillsRegistryIndexUrl } from "./safe-url";

function enrichRemoteConfig(remote: RemoteConfigFields): RemoteConfig {
  return {
    ...remote,
    pullBase: parseRemotePullBase(remote.url),
  };
}

function enrichSkillsRegistry(registry: SkillsRegistryConfigFields): SkillsRegistryConfig {
  return {
    ...registry,
    indexUrl: resolveSkillsRegistryIndexUrl(registry.url),
  };
}

/** Attach parsed remote pull bases and registry index URLs (env/github/gitlab only). */
export function enrichAgentConfig(raw: unknown): AgentConfig {
  const parsed = AgentConfigSchema.parse(raw);
  const enriched: AgentConfig = { ...parsed };
  if (parsed.remote !== undefined) {
    enriched.remote = enrichRemoteConfig(parsed.remote);
  }
  if (parsed.skills?.registry !== undefined) {
    enriched.skills = {
      ...parsed.skills,
      registry: enrichSkillsRegistry(parsed.skills.registry),
    };
  }
  return enriched;
}