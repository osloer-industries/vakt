import type { RoutingEventRow, SandboxSessionRow, ToolCallRow } from "./schemas";

export type AuditExportTable = "tool_calls" | "routing_events" | "sandbox_sessions" | "all";

export function parseAuditExportTable(value: string | undefined): AuditExportTable {
  const v = value ?? "tool_calls";
  switch (v) {
    case "tool_calls":
    case "routing_events":
    case "sandbox_sessions":
    case "all":
      return v;
    default:
      return "tool_calls";
  }
}

function hourBucket(ms: number): number {
  return Math.floor(ms / 3_600_000) * 3_600_000;
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx] ?? null;
}

function durationMs(row: ToolCallRow): number {
  if (row.duration_ms !== null && row.duration_ms !== undefined) return row.duration_ms;
  if (row.ended_at !== null && row.ended_at !== undefined) {
    return row.ended_at - row.started_at;
  }
  return 0;
}

export interface AuditAggregateOptions {
  includeNames?: boolean;
}

function countDenyRules(rows: ToolCallRow[], includeNames: boolean): Record<string, number> {
  const byRule: Record<string, number> = {};
  for (const row of rows) {
    if (row.policy_result !== "deny") continue;
    const rule = row.policy_rule;
    if (rule === null || rule === undefined) continue;
    const key = includeNames ? rule : "rule";
    byRule[key] = (byRule[key] ?? 0) + 1;
  }
  return byRule;
}

export function aggregateToolCalls(rows: ToolCallRow[], opts: AuditAggregateOptions = {}): Record<string, unknown> {
  const byPolicy: Record<string, number> = {};
  const durations: number[] = [];

  for (const row of rows) {
    const policy = row.policy_result ?? "unknown";
    byPolicy[policy] = (byPolicy[policy] ?? 0) + 1;
    durations.push(durationMs(row));
  }

  const sortedDurations = durations.toSorted((a, b) => a - b);
  const byRule = countDenyRules(rows, opts.includeNames === true);

  const byHour: Record<string, number> = {};
  for (const row of rows) {
    const key = new Date(hourBucket(row.started_at)).toISOString();
    byHour[key] = (byHour[key] ?? 0) + 1;
  }

  const summary: Record<string, unknown> = {
    total: rows.length,
    by_policy_result: byPolicy,
    by_hour: byHour,
    duration_ms: {
      p50: percentile(sortedDurations, 50),
      p95: percentile(sortedDurations, 95),
    },
  };

  if (Object.keys(byRule).length > 0) {
    summary.deny_rule_hits = byRule;
  }

  if (opts.includeNames === true) {
    const byServer: Record<string, number> = {};
    const byTool: Record<string, number> = {};
    for (const row of rows) {
      byServer[row.server_name] = (byServer[row.server_name] ?? 0) + 1;
      byTool[row.tool_name] = (byTool[row.tool_name] ?? 0) + 1;
    }
    summary.by_server = byServer;
    summary.by_tool = byTool;
  }

  return summary;
}

export function aggregateRoutingEvents(
  rows: RoutingEventRow[],
): Record<string, unknown> {
  const byBackend: Record<string, number> = {};
  const byHour: Record<string, number> = {};
  let fallbackCount = 0;
  let rejections = 0;
  const latencies: number[] = [];

  for (const row of rows) {
    byBackend[row.backend] = (byBackend[row.backend] ?? 0) + 1;
    const hour = new Date(hourBucket(row.routed_at)).toISOString();
    byHour[hour] = (byHour[hour] ?? 0) + 1;
    if (row.fallback_from !== null && row.fallback_from !== "") fallbackCount += 1;
    if (row.rejected_reason !== null && row.rejected_reason !== "") rejections += 1;
    if (row.latency_ms !== null) latencies.push(row.latency_ms);
  }

  const sortedLatencies = latencies.toSorted((a, b) => a - b);

  return {
    total: rows.length,
    by_backend: byBackend,
    by_hour: byHour,
    fallback_count: fallbackCount,
    rejected_count: rejections,
    latency_ms: {
      p50: percentile(sortedLatencies, 50),
      p95: percentile(sortedLatencies, 95),
    },
  };
}

export function aggregateSandboxSessions(
  rows: SandboxSessionRow[],
): Record<string, unknown> {
  const byStatus: Record<string, number> = {};
  const byProvider: Record<string, number> = {};
  for (const row of rows) {
    byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
    byProvider[row.provider] = (byProvider[row.provider] ?? 0) + 1;
  }
  return {
    total: rows.length,
    by_status: byStatus,
    by_provider: byProvider,
  };
}
