import "server-only";
import { plan, type PlanMeta } from "./ai";
import { interactiveProviders, interactiveReply, type InteractiveEngine, type InteractiveTelemetry } from "./interactive-providers";
import { getNebiusConfig, parseModelOutput, PLANNER_SYSTEM_PROMPT } from "./nebius";
import type { PlanResult } from "./planner";

type WebPlan = PlanResult & Omit<PlanMeta, "engine" | "telemetry"> & {
  engine: PlanMeta["engine"] | InteractiveEngine;
  telemetry: PlanMeta["telemetry"] | InteractiveTelemetry;
};

export function configuredWebPlanner(): WebPlan["engine"] {
  return interactiveProviders()[0]?.name ?? (getNebiusConfig() ? "nebius" : "rules");
}

export async function planWeb(text: string, contextTask?: string): Promise<WebPlan> {
  const providers = interactiveProviders();
  const input = { message: text.slice(0, 500), currentTask: contextTask?.slice(0, 200) ?? null };

  for (const provider of providers) {
    try {
      const { content, telemetry } = await interactiveReply(provider, PLANNER_SYSTEM_PROMPT, input, "plan");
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
