import { isRecord } from "./type-guards";

export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
}

export function extractModelFromBody(body: unknown): string {
  if (!isRecord(body)) return "unknown";
  const model = body.model;
  return typeof model === "string" && model.length > 0 ? model : "unknown";
}

export function extractStreamFlag(body: unknown): boolean {
  if (!isRecord(body)) return false;
  return body.stream === true;
}

export function usageFromCompletionJson(data: unknown): TokenUsage | undefined {
  if (!isRecord(data)) return undefined;
  const usage = data.usage;
  if (!isRecord(usage)) return undefined;

  const inputTokens = typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : undefined;
  const outputTokens = typeof usage.completion_tokens === "number" ? usage.completion_tokens : undefined;
  if (inputTokens === undefined && outputTokens === undefined) return undefined;
  const tokenUsage: TokenUsage = {};
  if (inputTokens !== undefined) tokenUsage.inputTokens = inputTokens;
  if (outputTokens !== undefined) tokenUsage.outputTokens = outputTokens;
  return tokenUsage;
}

function usageFromSseDataLine(line: string): TokenUsage | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data:")) return undefined;
  const payload = trimmed.slice("data:".length).trim();
  if (payload === "" || payload === "[DONE]") return undefined;
  try {
    const parsed: unknown = JSON.parse(payload);
    return usageFromCompletionJson(parsed);
  } catch {
    return undefined;
  }
}

function deferredTokenUsage(): {
  promise: Promise<TokenUsage | undefined>;
  settle: (usage: TokenUsage | undefined) => void;
} {
  const box: { settle?: (usage: TokenUsage | undefined) => void } = {};
  const promise = new Promise<TokenUsage | undefined>((resolve) => {
    box.settle = resolve;
  });
  const settle = (usage: TokenUsage | undefined): void => {
    box.settle?.(usage);
  };
  return { promise, settle };
}

/**
 * Pass-through stream that records usage from the final SSE chunk when present.
 */
export function teeSseForUsage(
  upstream: ReadableStream<Uint8Array>,
): { stream: ReadableStream<Uint8Array>; usage: Promise<TokenUsage | undefined> } {
  const { promise: usage, settle: settleUsage } = deferredTokenUsage();

  const decoder = new TextDecoder();
  let buffer = "";
  let lastUsage: TokenUsage | undefined;

  const transform = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const u = usageFromSseDataLine(line);
        if (u !== undefined) lastUsage = u;
      }
      controller.enqueue(chunk);
    },
    flush() {
      if (buffer.length > 0) {
        const u = usageFromSseDataLine(buffer);
        if (u !== undefined) lastUsage = u;
      }
      settleUsage(lastUsage);
    },
  });

  return { stream: upstream.pipeThrough(transform), usage };
}

export function computeUsageCost(
  pricing: { inputPerMTok: number; outputPerMTok: number } | undefined,
  usage: TokenUsage | undefined,
): number | undefined {
  if (pricing === undefined || usage === undefined) return undefined;
  const { inputTokens, outputTokens } = usage;
  if (inputTokens === undefined || outputTokens === undefined) return undefined;
  return (inputTokens * pricing.inputPerMTok + outputTokens * pricing.outputPerMTok) / 1_000_000;
}