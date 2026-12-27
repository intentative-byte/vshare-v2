import { createHash } from "node:crypto";
import type { ModelProvider, ModelReply, ModelRequest } from "../model-provider";
import { checkReply } from "./gate.ts";

/** The record of calls. In the app it is the database. */
export type Ledger = {
  /** Null when the day's budget would be passed. */
  reserve(call: { feature: string; provider: string; model: string; promptVersion: string; requestSha256: string; worstCaseUsd: number }): Promise<string | null>;
  settle(id: string, result: { status: "accepted" | "rejected" | "failed"; costUsd: number | null; inputTokens: number | null; outputTokens: number | null; response: string | null; reasons: string[] }): Promise<boolean>;
};

export type Grounded = { ok: true; reply: ModelReply; callId: string } | { ok: false; reasons: string[] };

/**
 * Budget, call, evidence gate, record. In that order, and closed at every step:
 * if the budget cannot be read, nothing is sent; if the record cannot be
 * written, the reply is not used.
 */
export async function runGrounded(provider: ModelProvider, ledger: Ledger, request: ModelRequest): Promise<Grounded> {
  if (request.grounding.length === 0) return { ok: false, reasons: ["nothing_to_ground_on"] };
  const id = await ledger.reserve({
    feature: request.feature,
    provider: provider.name,
    model: provider.model,
    promptVersion: request.promptVersion,
    requestSha256: createHash("sha256").update(JSON.stringify(request)).digest("hex"),
    worstCaseUsd: provider.worstCaseUsd(request),
  });
  if (!id) return { ok: false, reasons: ["over_budget"] };

  const outcome = await provider.complete(request);
  const reasons = outcome.ok ? checkReply(outcome.reply, request.grounding, request.maxWords) : [outcome.reason];
  const recorded = await ledger.settle(id, {
    status: !outcome.ok ? "failed" : reasons.length > 0 ? "rejected" : "accepted",
    costUsd: outcome.usage?.costUsd ?? null,
    inputTokens: outcome.usage?.inputTokens ?? null,
    outputTokens: outcome.usage?.outputTokens ?? null,
    response: outcome.raw ?? null,
    reasons,
  });
  if (!recorded) return { ok: false, reasons: [...reasons, "not_recorded"] };
  return outcome.ok && reasons.length === 0 ? { ok: true, reply: outcome.reply, callId: id } : { ok: false, reasons };
}
