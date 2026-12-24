import { describe, it, expect } from "bun:test";
import { aggregateToolCalls } from "./audit-export";

describe("aggregateToolCalls", () => {
  it("does not include session ids in aggregate output", () => {
    const summary = aggregateToolCalls([
      {
        id: 1,
        session_id: "secret-session",
        server_name: "github",
        tool_name: "list_repos",
        runtime: "local",
        provider: "cursor",
        policy_result: "allow",
        policy_rule: null,
        started_at: 1_700_000_000_000,
        ended_at: 1_700_000_000_050,
        duration_ms: 50,
        response_ok: 1,
        error_code: null,
      },
    ]);
    expect(JSON.stringify(summary)).not.toContain("secret-session");
    expect(summary.by_server).toBeUndefined();
  });

  it("includes server names when includeNames is set", () => {
    const summary = aggregateToolCalls([
      {
        id: 1,
        session_id: "s",
        server_name: "github",
        tool_name: "list_repos",
        runtime: "local",
        provider: "cursor",
        policy_result: "deny",
        policy_rule: "rule-a",
        started_at: 1_700_000_000_000,
        ended_at: 1_700_000_000_010,
        duration_ms: 10,
        response_ok: 0,
        error_code: null,
      },
    ], { includeNames: true });
    expect(summary.by_server).toEqual({ github: 1 });
  });
});