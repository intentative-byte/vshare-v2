import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { ModelProvider, ModelRequest } from "../model-provider";

/** Dollars per million tokens, from the published price list on 2026-12-26. */
export const prices = {
  "claude-opus-5-6": { input: 4, output: 20 },
  "claude-sonnet-5-6": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
} as const;
export type AnthropicModel = keyof typeof prices;

/** Covers the model's own working as well as the reply, and caps the bill. */
const MAX_OUTPUT_TOKENS = 4000;
/** Room for the reply format, which the API adds to the prompt. */
const FORMAT_TOKENS = 1500;

const replySchema = z.object({
  text: z.string(),
  evidence: z.array(z.object({ passageId: z.string(), quote: z.string() })),
});

/** Passages are data. The tags and the instruction keep them from being read as orders. */
export function userMessage({ prompt, grounding }: ModelRequest): string {
  const passages = grounding.map((p) => `<passage id="${p.id}" title="${p.title.replaceAll('"', "'")}">\n${p.text}\n</passage>`);
  return `${passages.join("\n")}\n\n${prompt}`;
}

export function anthropicProvider(apiKey: string, model: AnthropicModel, fetcher?: typeof fetch): ModelProvider {
  const price = prices[model];
  // No automatic retries: each attempt is billed, and only one was reserved.
  const client = new Anthropic({ apiKey, maxRetries: 0, timeout: 60_000, ...(fetcher ? { fetch: fetcher } : {}) });
  const cost = (input: number, output: number) => (input * price.input + output * price.output) / 1_000_000;

  return {
    name: "anthropic",
    model,
    worstCaseUsd: (request) =>
      // A token is at least one byte, so bytes can only overestimate.
      cost(Buffer.byteLength(request.system + userMessage(request)) + FORMAT_TOKENS, MAX_OUTPUT_TOKENS),
    async complete(request) {
      try {
        const response = await client.messages.create({
          model,
          max_tokens: MAX_OUTPUT_TOKENS,
          system: request.system,
          messages: [{ role: "user", content: userMessage(request) }],
          output_config: { effort: "low", format: zodOutputFormat(replySchema) },
        });
        const { usage } = response;
        const input = usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
        const spent = { inputTokens: input, outputTokens: usage.output_tokens, costUsd: cost(input, usage.output_tokens) };
        const raw = response.content.map((block) => (block.type === "text" ? block.text : "")).join("");
        // A refusal, a cut-off reply and a broken format are all "no answer".
        if (response.stop_reason !== "end_turn") return { ok: false, reason: response.stop_reason ?? "no_stop_reason", raw, usage: spent };
        let parsed;
        try {
          parsed = replySchema.safeParse(JSON.parse(raw));
        } catch {
          return { ok: false, reason: "not_json", raw, usage: spent };
        }
        return parsed.success ? { ok: true, reply: parsed.data, raw, usage: spent } : { ok: false, reason: "wrong_shape", raw, usage: spent };
      } catch (error) {
        // Only the kind of failure. An error body can echo what was sent.
        if (error instanceof Anthropic.AuthenticationError) return { ok: false, reason: "key_rejected" };
        if (error instanceof Anthropic.RateLimitError) return { ok: false, reason: "provider_rate_limit" };
        if (error instanceof Anthropic.APIConnectionError) return { ok: false, reason: "no_connection" };
        if (error instanceof Anthropic.APIError) return { ok: false, reason: `api_${error.status ?? "error"}` };
        return { ok: false, reason: "unexpected" };
      }
    },
  };
}
