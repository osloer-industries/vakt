# What vakt measures (telemetry)

vakt records **metadata-only** audit events and OpenTelemetry spans for MCP tool calls and model-router
completions. Prompt text, completions, and tool arguments are never written to spans or exports.

## Synthetic public demo

The numbers in the latest release `demo-metrics.json` asset are **synthetic**. They are produced by a
deterministic script that exercises the real audit store and router handler against mock backends — not from
any developer machine's `~/.agents/audit.db`.

Reproduce locally:

```bash
bun run scripts/demo-telemetry.ts
```

This writes `demo-metrics.json` in the repository root with:

| Section | Meaning |
| --- | --- |
| `tool_calls` | Aggregate counts by policy result, top deny rules, hourly buckets |
| `routing` | Backend mix, fallback count, routing latency percentiles |
| `proxy_overhead_ms_bucketed` | Policy decision overhead (bucketed for stable diffs) |
| `cost_index` | Fixture-priced estimate vs routing everything to the frontier backend |

## OpenTelemetry (including Langfuse Cloud EU)

Configure OTLP export in `~/.agents/config.json` or via environment:

```bash
export LANGFUSE_PUBLIC_KEY=pk-lf-...
export LANGFUSE_SECRET_KEY=sk-lf-...
export LANGFUSE_BASE_URL=https://cloud.langfuse.com
```

When both Langfuse keys are set and `otel.endpoint` is omitted, vakt derives
`https://cloud.langfuse.com/api/public/otel` with `http/protobuf` and Basic auth. Explicit `otel.*` settings
always win for endpoint and protocol.

Router spans use GenAI semantic conventions (`gen_ai.operation.name`, `gen_ai.usage.*`, `vakt.route.*`).
Proxy spans remain `vakt.tool_call`.

## Sharing audit data safely

Use aggregate export for anything that leaves the machine:

```bash
vakt audit export --aggregate
vakt audit export --table routing_events --aggregate
```

Add `--include-names` only when server/tool names are acceptable in the destination.
