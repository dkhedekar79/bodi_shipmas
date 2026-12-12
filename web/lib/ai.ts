import "server-only";
import { rulePlan, validateCommand, type Command, type PlanResult } from "./planner";
import { getNebiusConfig, planWithNebius, NebiusError, NebiusTelemetry } from "./nebius";

export type PlanMeta = {
  engine: "nebius" | "rules";
  simulated: boolean;            // true when no model was called (rule-based)
  telemetry: NebiusTelemetry | null;
  fallbackReason?: string;       // why a live call fell back to rules
};

export function aiConfigured() { return !!getNebiusConfig(); }

/** Plan with Nebius Token Factory when configured; otherwise (or on failure) the labelled rule-based planner. */
export async function plan(text: string, contextTask?: string, previousPlan?: Command): Promise<PlanResult & PlanMeta> {
  let fallbackReason: string | undefined;
  let telemetry: NebiusTelemetry | null = null;
  if (getNebiusConfig()) {
    try {
      const r = await planWithNebius(text, contextTask, { previousPlan });
      return { ...r.result, engine: "nebius", simulated: false, telemetry: r.telemetry };
    } catch (e) {
      const err = e as NebiusError;
      fallbackReason = err.code || "error";
      telemetry = err.telemetry ?? null;
      console.warn("nebius_planner_fallback", fallbackReason);
    }
  }
  const r = rulePlan(text, contextTask);
  if (r.ok) r.command = validateCommand(r.command.type, r.command.payload);
  return { ...r, engine: "rules", simulated: true, telemetry, fallbackReason: fallbackReason ?? "not_configured" };
}
