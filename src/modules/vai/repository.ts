import "server-only";

import { createPrivilegedClient } from "@/platform/db/server";
import { getEnv } from "@/platform/env";
import { logger } from "@/platform/logger";
import type { Ledger } from "./provider/run";

/** The shared record of model calls. The database holds the budget, so every server shares one. */
export const modelCallLedger: Ledger = {
  async reserve(call) {
    const { data, error } = await createPrivilegedClient().rpc("reserve_model_call", {
      p_feature: call.feature,
      p_provider: call.provider,
      p_model: call.model,
      p_prompt_version: call.promptVersion,
      p_request_sha256: call.requestSha256,
      p_worst_case_usd: call.worstCaseUsd,
      p_daily_budget_usd: getEnv().AI_DAILY_BUDGET_USD,
    });
    if (error) logger.error({ event: "model_call_not_reserved", detail: error.message });
    return error ? null : (data as string | null);
  },
  async settle(id, result) {
    const { error } = await createPrivilegedClient().rpc("settle_model_call", {
      p_id: id,
      p_status: result.status,
      p_cost_usd: result.costUsd,
      p_input_tokens: result.inputTokens,
      p_output_tokens: result.outputTokens,
      p_response: result.response,
      p_reasons: result.reasons,
    });
    if (error) logger.error({ event: "model_call_not_recorded", detail: error.message });
    return !error;
  },
};
