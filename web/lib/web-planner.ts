import "server-only";
import { plan, type PlanMeta } from "./ai";
import { getNebiusConfig, parseModelOutput, PLANNER_SYSTEM_PROMPT, type NebiusTelemetry } from "./nebius";
import { elevenLabsReply, getElevenLabsConfig } from "./elevenlabs";
import type { PlanResult } from "./planner";

const GROQ_MODEL = "openai/gpt-oss-20b";

type WebPlan = PlanResult & Omit<PlanMeta, "engine" | "telemetry"> & {
  engine: PlanMeta["engine"] | "groq" | "elevenlabs";
  telemetry: PlanMeta["telemetry"] | (Omit<NebiusTelemetry, "provider" | "model"> & { provider: "groq" | "elevenlabs"; model: string | null });
};

function groqKey() {
  const key = process.env.GROQ_API_KEY?.trim();
  return key && key !== "your-groq-api-key" ? key : undefined;
}

export function configuredWebPlanner(): WebPlan["engine"] {
  if (getElevenLabsConfig()) return "elevenlabs";
  if (groqKey()) return "groq";
  return getNebiusConfig() ? "nebius" : "rules";
}

function tokenCount(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function parseWebPlan(content: string) {
  const result = parseModelOutput(content);
  if (result.ok && result.command.type === "agent_task") throw new Error("Unsupported web plan");
  return result;
}

async function planWithGroq(apiKey: string, text: string, contextTask?: string): Promise<WebPlan> {
  const started = performance.now();
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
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
        { role: "system", content: PLANNER_SYSTEM_PROMPT },
        { role: "user", content: JSON.stringify({ message: text.slice(0, 500), currentTask: contextTask?.slice(0, 200) ?? null }) },
      ],
    }),
  });
  if (!response.ok) throw new Error(`Groq HTTP ${response.status}`);

  const completion = await response.json();
  const latencyMs = Math.max(1, Math.round(performance.now() - started));
  const content = completion?.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new Error("Groq returned no plan");
  const result = parseWebPlan(content);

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

async function planWebFallback(text: string, contextTask?: string): Promise<WebPlan> {
  const key = groqKey();
  if (!key) return plan(text, contextTask);

  try {
    return await planWithGroq(key, text, contextTask);
  } catch {
    console.warn("web_planner_groq_fallback");
    const fallback = await plan(text, contextTask);
    if (fallback.fallbackReason === "not_configured") {
      return { ...fallback, fallbackReason: "groq_unavailable" };
    }
    return fallback;
  }
}

export async function planWeb(text: string, contextTask?: string): Promise<WebPlan> {
  const config = getElevenLabsConfig();
  if (!config) return planWebFallback(text, contextTask);

  try {
    const started = performance.now();
    const reply = await elevenLabsReply(config, PLANNER_SYSTEM_PROMPT, {
      message: text.slice(0, 500), currentTask: contextTask?.slice(0, 200) ?? null,
    });
    return {
      ...parseWebPlan(reply),
      engine: "elevenlabs",
      simulated: false,
      telemetry: {
        provider: "elevenlabs", model: null, latencyMs: Math.max(1, Math.round(performance.now() - started)),
        promptTokens: null, completionTokens: null, totalTokens: null, tokensPerSec: null,
      },
    };
  } catch {
    console.warn("elevenlabs_web_planner_fallback");
    const fallback = await planWebFallback(text, contextTask);
    return fallback.fallbackReason === "not_configured" ? { ...fallback, fallbackReason: "elevenlabs_unavailable" } : fallback;
  }
}
