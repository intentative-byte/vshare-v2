import { describe, expect, it, vi } from "vitest";
import { parseEnv } from "@/platform/env";
import type { ModelReply, ModelRequest } from "@/modules/vai/model-provider";
import { anthropicProvider } from "@/modules/vai/provider/anthropic";
import { explainCardRequest } from "@/modules/vai/provider/explain-card";
import { checkReply, numbersIn } from "@/modules/vai/provider/gate";
import { mockProvider } from "@/modules/vai/provider/mock";
import { runGrounded, type Ledger } from "@/modules/vai/provider/run";

const KEY = "test-key-that-is-not-real-0000";
const grounding = [
  { id: "card", title: "The Measure of a Shadow", text: "The shadow was one-fiftieth of a circle. The distance was 5,000 stades, so the whole is 250,000 stades." },
];
const request = explainCardRequest(grounding, { name: "Explore", ages: "9–12", voice: "Short sentences." });
const good: ModelReply = {
  text: "One part of the circle was measured, and then multiplied until it made the whole: 250,000 stades.",
  evidence: [{ passageId: "card", quote: "so the whole is 250,000 stades" }],
};

function ledger(allow = true, writes = true) {
  const settled: Array<Parameters<Ledger["settle"]>[1]> = [];
  const book: Ledger = { reserve: vi.fn(async () => (allow ? "call-1" : null)), settle: async (_id, result) => (settled.push(result), writes) };
  return { book, settled };
}

describe("the evidence gate", () => {
  it("passes a reply whose quotes and numbers are all in the passages", () => {
    expect(checkReply(good, grounding, 160)).toEqual([]);
  });
  it.each<[string, Partial<ModelReply>]>([
    ["no_evidence", { evidence: [] }],
    ["unknown_source", { evidence: [{ passageId: "elsewhere", quote: "so the whole is 250,000 stades" }] }],
    ["quote_not_in_source", { evidence: [{ passageId: "card", quote: "so the whole is 40,000 kilometres" }] }],
    ["quote_not_in_source", { evidence: [{ passageId: "card", quote: "the" }] }],
    ["number_not_in_source", { text: `${good.text} That was 2,200 years ago.` }],
    ["number_not_in_source", { text: `${good.text} He was within two percent.` }],
    ["link_or_markup", { text: `${good.text} See https://example.com` }],
    ["link_or_markup", { text: `${good.text} <b>Wow</b>` }],
    ["too_short", { text: "Yes." }],
    ["too_long", { text: "word ".repeat(200) }],
  ])("discards the reply: %s", (reason, over) => {
    expect(checkReply({ ...good, ...over }, grounding, 160)).toContain(reason);
  });
  it("reads a number the same however it is written", () => {
    expect(numbersIn("250,000")).toEqual(numbersIn("250000"));
    expect(numbersIn("fifty")).toEqual(numbersIn("50"));
  });
});

describe("a metered call", () => {
  it("is not made at all without budget, or without passages", async () => {
    const provider = mockProvider();
    const complete = vi.spyOn(provider, "complete");
    expect(await runGrounded(provider, ledger(false).book, request)).toEqual({ ok: false, reasons: ["over_budget"] });
    const { book } = ledger();
    expect(await runGrounded(provider, book, { ...request, grounding: [] })).toEqual({ ok: false, reasons: ["nothing_to_ground_on"] });
    expect(book.reserve).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });
  it("returns an accepted reply and records it", async () => {
    const { book, settled } = ledger();
    expect(await runGrounded(mockProvider(() => good), book, request)).toMatchObject({ ok: true, reply: good });
    expect(settled).toMatchObject([{ status: "accepted", reasons: [] }]);
  });
  it("records a rejected reply but never returns it", async () => {
    const { book, settled } = ledger();
    const result = await runGrounded(mockProvider(() => ({ ...good, evidence: [] })), book, request);
    expect(result).toEqual({ ok: false, reasons: ["no_evidence"] });
    expect(JSON.stringify(result)).not.toContain("250,000");
    expect(settled).toMatchObject([{ status: "rejected" }]);
  });
  it("does not use a reply it could not record", async () => {
    expect(await runGrounded(mockProvider(() => good), ledger(true, false).book, request)).toEqual({ ok: false, reasons: ["not_recorded"] });
  });
});

describe("the Anthropic adapter, against a stand-in server", () => {
  const reply = (over: object = {}, status = 200) => {
    const seen: Array<{ url: string; headers: Headers; body: Record<string, unknown> }> = [];
    const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
      return new Response(
        JSON.stringify(
          status === 200
            ? { id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-6", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(good) }], usage: { input_tokens: 1000, output_tokens: 500 }, ...over }
            : { type: "error", error: { type: "an_error", message: `the body mentions ${KEY}` } },
        ),
        { status, headers: { "content-type": "application/json" } },
      );
    });
    return { seen, fetcher: fetcher as unknown as typeof fetch, calls: fetcher };
  };
  const ask = (server: ReturnType<typeof reply>) => anthropicProvider(KEY, "claude-opus-5-6", server.fetcher).complete(request as ModelRequest);

  it("sends the passages and the format, no sampling settings and nobody's identity", async () => {
    const server = reply();
    const outcome = await ask(server);
    expect(outcome).toMatchObject({ ok: true, reply: good, usage: { inputTokens: 1000, outputTokens: 500, costUsd: 0.014 } });
    const [{ url, headers, body }] = server.seen as [(typeof server.seen)[0]];
    expect(url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    expect(headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(body).toMatchObject({ model: "claude-opus-5-6", max_tokens: 4000, output_config: { effort: "low", format: { type: "json_schema" } } });
    expect(body).not.toHaveProperty("temperature");
    expect(body).not.toHaveProperty("metadata");
    expect(JSON.stringify(body)).toContain("5,000 stades");
  });
  it.each(["refusal", "max_tokens", "schema_enforcement_failed"])("treats %s as no answer, and still counts the cost", async (stop_reason) => {
    expect(await ask(reply({ stop_reason }))).toMatchObject({ ok: false, reason: stop_reason, usage: { costUsd: 0.014 } });
  });
  it("treats a broken format as no answer", async () => {
    expect(await ask(reply({ content: [{ type: "text", text: "{oh" }] }))).toMatchObject({ ok: false, reason: "not_json" });
    expect(await ask(reply({ content: [{ type: "text", text: "{}" }] }))).toMatchObject({ ok: false, reason: "wrong_shape" });
  });
  it.each([[401, "key_rejected"], [429, "provider_rate_limit"], [500, "api_500"]])("tries once on a %i, and never repeats the error body", async (status, reason) => {
    const server = reply({}, status);
    const outcome = await ask(server);
    expect(outcome).toEqual({ ok: false, reason });
    expect(server.calls).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(outcome)).not.toContain(KEY);
  });
  it("reserves at least what a call can cost", () => {
    const worst = anthropicProvider(KEY, "claude-opus-5-6").worstCaseUsd(request);
    expect(worst).toBeGreaterThan((4000 * 20) / 1e6);
    expect(worst).toBeLessThan(0.15);
  });
});

describe("switching it on", () => {
  it("is off by default", () => {
    expect(parseEnv({})).toMatchObject({ AI_PROVIDER: "off", AI_DAILY_BUDGET_USD: 0 });
  });
  it("refuses to start half configured, and refuses the stand-in in production", () => {
    expect(() => parseEnv({ AI_PROVIDER: "anthropic" })).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => parseEnv({ AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: KEY })).toThrow(/budget/);
    expect(() => parseEnv({ AI_PROVIDER: "mock", NODE_ENV: "production" })).toThrow(/tests/);
    expect(parseEnv({ AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: KEY, AI_DAILY_BUDGET_USD: "2" }).AI_DAILY_BUDGET_USD).toBe(2);
  });
});
