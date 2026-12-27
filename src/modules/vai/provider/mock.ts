import type { ModelProvider, ModelReply, ModelRequest } from "../model-provider";

/**
 * A stand-in for tests and for exercising the benchmark without paying. It
 * only repeats the first sentence of each passage, so it says nothing about how
 * good a real model would be, and it is refused in production.
 */
export function mockProvider(answer?: (request: ModelRequest) => ModelReply): ModelProvider {
  const repeat = ({ grounding }: ModelRequest): ModelReply => {
    const evidence = grounding.map((p) => ({ passageId: p.id, quote: /^.*?[.!?](?=\s|$)/s.exec(p.text)?.[0] ?? p.text }));
    return { text: evidence.map((e) => e.quote).join(" "), evidence };
  };
  return {
    name: "mock",
    model: "mock-repeats-the-source",
    worstCaseUsd: () => 0.000001,
    async complete(request) {
      const reply = (answer ?? repeat)(request);
      return { ok: true, reply, raw: JSON.stringify(reply), usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 } };
    },
  };
}
