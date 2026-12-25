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
  const { remote, skills, mcp, ...rest } = parsed;
  const enriched: AgentConfig = { ...rest };
  if (remote !== undefined) {
    enriched.remote = enrichRemoteConfig(remote);
  }
  if (skills?.registry !== undefined) {
    enriched.skills = {
      registry: enrichSkillsRegistry(skills.registry),
    };
  } else if (skills !== undefined) {
    enriched.skills = {};
  }
  if (mcp?.approvedRegistryIds !== undefined) {
    enriched.mcp = { approvedRegistryIds: mcp.approvedRegistryIds };
  }
  return enriched;
}