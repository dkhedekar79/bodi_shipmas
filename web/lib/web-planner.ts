import "server-only";
import { plan, type PlanMeta } from "./ai";
import {
  GROQ_CHAT_URL, GROQ_MODEL, groqKey, interactiveProviders, interactiveReply,
  type InteractiveEngine, type InteractiveTelemetry,
} from "./interactive-providers";
import { getNebiusConfig, parseModelOutput, PLANNER_SYSTEM_PROMPT } from "./nebius";
import type { Command, PlanResult } from "./planner";

export { GROQ_CHAT_URL, GROQ_MODEL, groqKey };

type WebPlan = PlanResult & Omit<PlanMeta, "engine" | "telemetry"> & {
  engine: PlanMeta["engine"] | InteractiveEngine;
  telemetry: PlanMeta["telemetry"] | InteractiveTelemetry;
};

export function configuredWebPlanner(): WebPlan["engine"] {
  return interactiveProviders()[0]?.name ?? (getNebiusConfig() ? "nebius" : "rules");
}

/** Plan with ElevenLabs and/or Groq (in the configured order), then Nebius or the labelled rules. */
export async function planWeb(text: string, contextTask?: string, draft?: Command): Promise<WebPlan> {
  const providers = interactiveProviders();
  const instructions = PLANNER_SYSTEM_PROMPT +
    (draft ? "\nUpdate previousPlan with the requested changes. Keep the parts the user did not change." : "");
  const input = {
    message: text.slice(0, 500), currentTask: contextTask?.slice(0, 200) ?? null,
    ...(draft && { previousPlan: draft }),
  };

  for (const provider of providers) {
    try {
      const { content, telemetry } = await interactiveReply(provider, instructions, input, "plan");
      const result = parseModelOutput(content);
      if (result.ok && result.command.type === "agent_task") throw new Error("Unsupported web plan");
      return { ...result, engine: provider.name, simulated: false, telemetry };
    } catch {
      console.warn("web_planner_provider_fallback", provider.name);
    }
  }

  const fallback = await plan(text, contextTask);
  if (providers.length && fallback.fallbackReason === "not_configured") {
    return { ...fallback, fallbackReason: `${providers[0].name}_unavailable` };
  }
  return fallback;
}
