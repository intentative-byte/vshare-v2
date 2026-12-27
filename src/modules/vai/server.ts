import "server-only";

import { getEnv } from "@/platform/env";
import type { ModelProvider, Passage } from "./model-provider";
import { anthropicProvider } from "./provider/anthropic";
import { explainCardRequest, type Audience } from "./provider/explain-card";
import { mockProvider } from "./provider/mock";
import { runGrounded, type Grounded } from "./provider/run";
import { modelCallLedger } from "./repository";

/** The configured model, or null. It is off unless somebody turns it on. */
function provider(): ModelProvider | null {
  const env = getEnv();
  if (env.AI_PROVIDER === "mock") return mockProvider();
  if (env.AI_PROVIDER === "anthropic") return anthropicProvider(env.ANTHROPIC_API_KEY!, env.AI_MODEL);
  return null;
}

export const isDraftingAvailable = () => provider() !== null;

/** A draft for a person to review. Never shown to a reader as it stands. */
export async function draftExplanation(grounding: Passage[], audience: Audience): Promise<Grounded> {
  const model = provider();
  return model ? runGrounded(model, modelCallLedger, explainCardRequest(grounding, audience)) : { ok: false, reasons: ["switched_off"] };
}
