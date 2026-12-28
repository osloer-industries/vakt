import { AuditStore } from "../lib/audit";
import {
  aggregateRoutingEvents,
  aggregateSandboxSessions,
  aggregateToolCalls,
  parseAuditExportTable,
} from "../lib/audit-export";

export function runAuditExport(opts: {
  since?: string;
  limit?: string;
  table?: string;
  aggregate?: boolean;
  includeNames?: boolean;
}): void {
  const store = new AuditStore();
  store.init();
  const since = opts.since ? new Date(opts.since).getTime() : 0;
  const limit = Number(opts.limit);
  const table = parseAuditExportTable(opts.table);
  const sinceOpt = since > 0 ? { since } : {};

  if (opts.aggregate) {
    const includeNames = opts.includeNames === true;
    if (table === "all") {
      const payload = {
        tool_calls: aggregateToolCalls(store.query({ ...sinceOpt, limit }), { includeNames }),
        routing_events: aggregateRoutingEvents(store.queryRoutingEvents({ ...sinceOpt, limit })),
        sandbox_sessions: aggregateSandboxSessions(
          store.listSessions().slice(0, limit).map((s) => ({
            id: s.id,
            provider: s.provider,
            container_id: s.container_id,
            image: s.image,
            repo: s.repo,
            name: s.name,
            status: s.status,
            created_at: s.created_at,
            closed_at: s.closed_at,
          })),
        ),
      };
      console.log(JSON.stringify(payload, null, 2));
      return;
    }
    if (table === "tool_calls") {
      console.log(JSON.stringify(aggregateToolCalls(store.query({ ...sinceOpt, limit }), { includeNames }), null, 2));
      return;
    }
    if (table === "routing_events") {
      console.log(JSON.stringify(aggregateRoutingEvents(store.queryRoutingEvents({ ...sinceOpt, limit })), null, 2));
      return;
    }
    if (table === "sandbox_sessions") {
      console.log(JSON.stringify(aggregateSandboxSessions(store.listSessions().slice(0, limit)), null, 2));
      return;
    }
  }

  if (table === "routing_events") {
    console.log(JSON.stringify(store.queryRoutingEvents({ ...sinceOpt, limit }), null, 2));
    return;
  }

  if (table === "sandbox_sessions") {
    console.log(JSON.stringify(store.listSessions().slice(0, limit), null, 2));
    return;
  }

  if (table === "all") {
    console.log(JSON.stringify({
      tool_calls: store.query({ ...sinceOpt, limit }),
      routing_events: store.queryRoutingEvents({ ...sinceOpt, limit }),
      sandbox_sessions: store.listSessions().slice(0, limit),
    }, null, 2));
    return;
  }

  console.log(JSON.stringify(store.query({ ...sinceOpt, limit }), null, 2));
}