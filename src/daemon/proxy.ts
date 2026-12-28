import { randomUUID } from "node:crypto";
import { PolicyEngine } from "../lib/policy";
import { AuditStore } from "../lib/audit";
import { recordToolCallSpan } from "../lib/otel";
import { JsonRpcFrameSchema, type JsonRpcFrame, type Policy } from "../lib/schemas";
import { isRecord, parseJsonUnknown, readString } from "../lib/type-guards";
import {
  extractToolsFromListResult,
  hashToolsList,
  isToolsListResultFrame,
} from "../lib/mcp-tools-list";

interface DenyData {
  rule: string;
  hint?: string;
  systemMessage: string;
}

function buildDenyData(rule: string): DenyData {
  const isWildcardServer = rule.includes('servers["*"]') || rule.includes("servers['*']");
  const isWildcardTool = rule.includes('["*"]') || rule.includes("['*']");
  
  let hint: string | undefined;
  if (isWildcardServer && isWildcardTool) {
    hint = "All tools on all servers are denied by default. Add specific allow rules.";
  } else if (isWildcardServer) {
    hint = "Tool is denied by wildcard server rule. Add specific server rule to allow.";
  } else if (isWildcardTool) {
    hint = "Tool matches wildcard deny pattern. Use specific tool name to allow.";
  }
  
  return {
    rule,
    ...(hint === undefined ? {} : { hint }),
    systemMessage: `vakt blocked tool — matched policy: ${rule}`,
  };
}

function denyFrame(id: unknown, toolName: string, data: DenyData): string {
  return JSON.stringify({
    jsonrpc: "2.0", id,
    error: { 
      code: -32603, 
      message: `vakt: tool '${toolName}' denied by policy`,
      data,
    },
  }) + "\n";
}

function toolsListDriftDenyFrame(id: unknown): string {
  return JSON.stringify({
    jsonrpc: "2.0",
    id,
    error: {
      code: -32603,
      message: "vakt: tools/list drift detected — pin mismatch (rug-pull protection)",
      data: {
        systemMessage: "vakt blocked MCP tools/list or tool call after tools/list hash drift",
      },
    },
  }) + "\n";
}

function parseFrameLine(line: string): JsonRpcFrame | null {
  try {
    return JsonRpcFrameSchema.parse(parseJsonUnknown(line));
  } catch {
    return null;
  }
}

function parseFrames(data: Buffer | Uint8Array): JsonRpcFrame[] {
  return Buffer.from(data).toString("utf-8")
    .split("\n")
    .filter(l => l.trim())
    // MCP uses newline-delimited JSON-RPC 2.0 over stdio; malformed lines are silently dropped
    // per spec: https://spec.modelcontextprotocol.io/specification/basic/transports/#stdio
    .flatMap(l => {
      const frame = parseFrameLine(l);
      return frame ? [frame] : [];
    });
}

export interface ProxyOptions {
  serverName: string;
  policy:     Policy | null;
  store:      AuditStore;
  sessionId?: string;
  provider?:  string;
  /** SHA-256 of canonical tools/list from last sync pin. */
  toolsListPinHash?: string;
  blockToolsListDrift?: boolean;
}

function recordDeniedToolCall(
  opts: ProxyOptions,
  sessionId: string,
  toolName: string,
  startedAt: number,
  policyRule: string | undefined,
): void {
  const endedAt = Date.now();
  opts.store.recordToolCall({
    sessionId, serverName: opts.serverName, toolName, runtime: "local",
    provider: opts.provider ?? "unknown", policyResult: "deny",
    startedAt, endedAt, responseOk: false,
    ...(policyRule === undefined ? {} : { policyRule }),
  });
  recordToolCallSpan({
    serverName: opts.serverName, toolName, runtime: "local",
    policyResult: "deny", provider: opts.provider ?? "unknown",
    sessionId, startedAt, endedAt, ok: false,
    ...(policyRule === undefined ? {} : { policyRule }),
  });
}

type PendingCall = { toolName: string; startedAt: number };

function handlePolicyToolCall(
  frame: JsonRpcFrame,
  engine: PolicyEngine,
  opts: ProxyOptions,
  sessionId: string,
  pending: Map<unknown, PendingCall>,
): { forwardLine: string | null; deniedLine: string | null } {
  const raw = JSON.stringify(frame) + "\n";
  const params = isRecord(frame.params) ? frame.params : {};
  const toolName = readString(params, "name") ?? "";
  const startedAt = Date.now();
  const checkResult = engine.checkTool(opts.serverName, toolName);
  if (checkResult.result === "deny") {
    const denyData = buildDenyData(checkResult.matchedRule ?? "unknown");
    recordDeniedToolCall(opts, sessionId, toolName, startedAt, checkResult.matchedRule);
    return { forwardLine: null, deniedLine: denyFrame(frame.id, toolName, denyData) };
  }
  if (frame.id !== undefined && frame.id !== null) {
    pending.set(frame.id, { toolName, startedAt });
  }
  return { forwardLine: raw, deniedLine: null };
}

export function createProxy(opts: ProxyOptions) {
  const engine    = opts.policy ? new PolicyEngine(opts.policy) : null;
  const sessionId = opts.sessionId ?? randomUUID();
  const pending   = new Map<unknown, PendingCall>();
  let toolsListDriftDetected = false;

  const blockOnDrift = (): boolean =>
    Boolean(opts.blockToolsListDrift && toolsListDriftDetected);

  /** Intercepts stdin data heading to the MCP server. Returns forwarded bytes and denied responses. */
  function interceptRequest(data: Buffer | Uint8Array): { forward: Buffer; denied: string[] } {
    const frames = parseFrames(data);
    const forward: string[] = [];
    const denied:  string[] = [];

    for (const frame of frames) {
      const raw = JSON.stringify(frame) + "\n";

      if (frame.method === "tools/call" && blockOnDrift()) {
        const params = isRecord(frame.params) ? frame.params : {};
        const toolName = readString(params, "name") ?? "";
        denied.push(toolsListDriftDenyFrame(frame.id));
        recordDeniedToolCall(opts, sessionId, toolName, Date.now(), "mcp.toolsListDrift");
        continue;
      }

      if (!engine || frame.method !== "tools/call") {
        forward.push(raw);
        continue;
      }

      const routed = handlePolicyToolCall(frame, engine, opts, sessionId, pending);
      if (routed.deniedLine) denied.push(routed.deniedLine);
      else if (routed.forwardLine) forward.push(routed.forwardLine);
    }

    return {
      forward: Buffer.from(forward.join("")),
      denied,
    };
  }

  function processToolsListFrame(frame: JsonRpcFrame): string | null {
    if (!isToolsListResultFrame(frame) || opts.toolsListPinHash === undefined) {
      return null;
    }
    const tools = extractToolsFromListResult(frame.result);
    const hash = hashToolsList(tools);
    if (hash === opts.toolsListPinHash) return null;
    toolsListDriftDetected = true;
    if (!opts.blockToolsListDrift) return null;
    return toolsListDriftDenyFrame(frame.id);
  }

  /** Intercepts stdout data from the MCP server. Records allowed calls and passes bytes through. */
  function interceptResponse(data: Buffer | Uint8Array): Buffer {
    const frames = parseFrames(data);
    const out: string[] = [];
    for (const frame of frames) {
      const driftDeny = processToolsListFrame(frame);
      if (driftDeny !== null) {
        out.push(driftDeny);
        continue;
      }

      if (frame.id !== undefined && frame.id !== null && pending.has(frame.id)) {
        const pendingCall = pending.get(frame.id);
        if (pendingCall === undefined) continue;
        const { toolName, startedAt } = pendingCall;
        pending.delete(frame.id);
        recordAllowed(toolName, startedAt);
      }
      out.push(JSON.stringify(frame) + "\n");
    }
    return Buffer.from(out.join(""));
  }

  /** Call after receiving a successful tool response to record in audit. */
  function recordAllowed(toolName: string, startedAt: number): void {
    const endedAt = Date.now();
    opts.store.recordToolCall({
      sessionId, serverName: opts.serverName, toolName, runtime: "local",
      provider: opts.provider ?? "unknown", policyResult: "allow",
      startedAt, endedAt, responseOk: true,
    });
    recordToolCallSpan({
      serverName: opts.serverName, toolName, runtime: "local",
      policyResult: "allow", provider: opts.provider ?? "unknown",
      sessionId, startedAt, endedAt, ok: true,
    });
  }

  return { interceptRequest, interceptResponse, recordAllowed };
}