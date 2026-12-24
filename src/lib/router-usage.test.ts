import { describe, it, expect } from "bun:test";
import {
  computeUsageCost,
  extractModelFromBody,
  extractStreamFlag,
  teeSseForUsage,
  usageFromCompletionJson,
} from "./router-usage";

describe("usageFromCompletionJson", () => {
  it("reads prompt and completion tokens from usage", () => {
    expect(usageFromCompletionJson({
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    })).toEqual({ inputTokens: 10, outputTokens: 5 });
  });

  it("returns undefined when usage is absent", () => {
    expect(usageFromCompletionJson({ choices: [] })).toBeUndefined();
  });
});

describe("teeSseForUsage", () => {
  it("captures usage from final SSE chunk", async () => {
    const payload = 'data: {"choices":[],"usage":{"prompt_tokens":3,"completion_tokens":7}}\n\ndata: [DONE]\n\n';
    const upstream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(payload));
        controller.close();
      },
    });
    const { stream, usage } = teeSseForUsage(upstream);
    const out = await new Response(stream).text();
    expect(out).toContain("prompt_tokens");
    expect(await usage).toEqual({ inputTokens: 3, outputTokens: 7 });
  });
});

describe("computeUsageCost", () => {
  it("computes cost from pricing and usage", () => {
    const cost = computeUsageCost(
      { inputPerMTok: 3, outputPerMTok: 15 },
      { inputTokens: 1_000_000, outputTokens: 100_000 },
    );
    expect(cost).toBeCloseTo(4.5);
  });
});

describe("extractModelFromBody", () => {
  it("returns model field when present", () => {
    expect(extractModelFromBody({ model: "gpt-4o" })).toBe("gpt-4o");
  });

  it("defaults to unknown", () => {
    expect(extractModelFromBody({})).toBe("unknown");
  });
});

describe("extractStreamFlag", () => {
  it("detects stream true", () => {
    expect(extractStreamFlag({ stream: true })).toBe(true);
  });
});