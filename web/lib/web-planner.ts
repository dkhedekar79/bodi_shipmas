import "server-only";
import { plan, type PlanMeta } from "./ai";
import { getNebiusConfig, parseModelOutput, PLANNER_SYSTEM_PROMPT, type NebiusTelemetry } from "./nebius";
import type { Command, PlanResult } from "./planner";

export const GROQ_MODEL = "openai/gpt-oss-20b";
export const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";

type WebPlan = PlanResult & Omit<PlanMeta, "engine" | "telemetry"> & {
  engine: PlanMeta["engine"] | "groq";
  telemetry: PlanMeta["telemetry"] | (Omit<NebiusTelemetry, "provider"> & { provider: "groq" });
};

export function groqKey(env: Record<string, string | undefined> = process.env) {
  const key = env.GROQ_API_KEY?.trim();
  return key && key !== "your-groq-api-key" ? key : undefined;
}

export function configuredWebPlanner(): WebPlan["engine"] {
  if (groqKey()) return "groq";
  return getNebiusConfig() ? "nebius" : "rules";
}

function tokenCount(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

async function planWithGroq(apiKey: string, text: string, contextTask?: string, draft?: Command): Promise<WebPlan> {
  const started = performance.now();
  const response = await fetch(GROQ_CHAT_URL, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(7000),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: GROQ_MODEL,
      reasoning_effort: "low",
      max_completion_tokens: 800,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: PLANNER_SYSTEM_PROMPT + (draft ? "\nUpdate previousPlan with the requested changes. Keep the parts the user did not change." : "") },
        { role: "user", content: JSON.stringify({
          message: text.slice(0, 500), currentTask: contextTask?.slice(0, 200) ?? null, previousPlan: draft,
        }) },
      ],
    }),
  });
  if (!response.ok) throw new Error(`Groq HTTP ${response.status}`);

  const completion = await response.json();
  const latencyMs = Math.max(1, Math.round(performance.now() - started));
  const content = completion?.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new Error("Groq returned no plan");
  const result = parseModelOutput(content);
  if (result.ok && result.command.type === "agent_task") throw new Error("Groq returned an unsupported plan");

  const completionTokens = tokenCount(completion.usage?.completion_tokens);
  return {
    ...result,
    engine: "groq",
    simulated: false,
    telemetry: {
      provider: "groq",
      model: typeof completion.model === "string" && completion.model ? completion.model : GROQ_MODEL,
      latencyMs,
      promptTokens: tokenCount(completion.usage?.prompt_tokens),
      completionTokens,
      totalTokens: tokenCount(completion.usage?.total_tokens),
      tokensPerSec: completionTokens === null ? null : Math.round(completionTokens * 10000 / latencyMs) / 10,
    },
  };
}

export async function planWeb(text: string, contextTask?: string, draft?: Command): Promise<WebPlan> {
  const key = groqKey();
  if (!key) return plan(text, contextTask);

  try {
    return await planWithGroq(key, text, contextTask, draft);
  } catch {
    console.warn("web_planner_groq_fallback");
    const fallback = await plan(text, contextTask);
    if (fallback.fallbackReason === "not_configured") {
      return { ...fallback, fallbackReason: "groq_unavailable" };
    }
    return fallback;
  }
}
