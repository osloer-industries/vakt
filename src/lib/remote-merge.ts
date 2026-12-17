import { join } from "node:path";
import { existsSync } from "node:fs";
import { isRecord, parseJsonUnknown } from "./type-guards";

/** Merge mcp-config.remote.json into mcp-config.json (remote entries tagged _source: remote). */
export async function mergeRemoteMcp(
  agentsDir: string,
  dryRun = false,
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