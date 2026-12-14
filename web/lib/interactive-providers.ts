import "server-only";
import { elevenLabsReply, getElevenLabsConfig, type ElevenLabsImage } from "./elevenlabs";
import type { NebiusTelemetry } from "./nebius";

export const GROQ_MODEL = "openai/gpt-oss-20b";
export const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";

export function groqKey(env: Record<string, string | undefined> = process.env) {
  const key = env.GROQ_API_KEY?.trim();
  return key && key !== "your-groq-api-key" ? key : undefined;
}
type InteractiveProvider =
  | { name: "elevenlabs"; config: NonNullable<ReturnType<typeof getElevenLabsConfig>> }
  | { name: "groq"; apiKey: string };

export type InteractiveEngine = InteractiveProvider["name"];
export type InteractiveTelemetry = Omit<NebiusTelemetry, "provider" | "model"> & { provider: InteractiveEngine; model: string | null };

export function isInteractiveEngine(engine: unknown): engine is InteractiveEngine {
  return engine === "groq" || engine === "elevenlabs";
}

export function interactiveProviders(previousEngine?: InteractiveEngine) {
  const providers: InteractiveProvider[] = [];
  const elevenLabs = getElevenLabsConfig();
  const groq = groqKey();
  if (elevenLabs) providers.push({ name: "elevenlabs", config: elevenLabs });
  if (groq) providers.push({ name: "groq", apiKey: groq });
  const preferred = previousEngine ?? process.env.BODI_AI_PROVIDER?.trim().toLowerCase();
  return preferred === "groq" ? providers.reverse() : providers;
}

/** ElevenLabs agents add voice/expression tags like "[happy]" or "[laughs]". Remove them before delivering a text reply. */
export function stripVoiceTags(text: string) {
  return text.replace(/\[(?:[a-z][a-z' -]{1,24})\]\s*/gi, "").replace(/\s+/g, " ").trim();
}

function tokenCount(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/** Only ElevenLabs is sent screenshots; the Groq model here reads text only. */
export const seesImages = (engine: InteractiveEngine) => engine === "elevenlabs";

export async function interactiveReply(provider: InteractiveProvider, instructions: string, input: unknown, flow: "plan" | "agent" | "text", images: ElevenLabsImage[] = []) {
  const started = performance.now();
  const elapsed = () => Math.max(1, Math.round(performance.now() - started));
  if (provider.name === "elevenlabs") {
    const timeout = flow === "text" ? 6000 : flow === "agent" ? (images.length ? 22_000 : 15_000) : 14_000;
    const content = await elevenLabsReply(provider.config, instructions, input, timeout, images);
    const telemetry: InteractiveTelemetry = {
      provider: "elevenlabs", model: null, latencyMs: elapsed(),
      promptTokens: null, completionTokens: null, totalTokens: null, tokensPerSec: null,
    };
    return { content, telemetry };
  }

  const response = await fetch(GROQ_CHAT_URL, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(flow === "agent" ? 10_000 : 7000),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${provider.apiKey}` },
    body: JSON.stringify({
      model: GROQ_MODEL,
      reasoning_effort: "low",
      max_completion_tokens: flow === "agent" ? 1600 : 800,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: instructions },
        { role: "user", content: JSON.stringify(input) },
      ],
    }),
  });
  if (!response.ok) throw new Error(`Groq HTTP ${response.status}`);

  const completion = await response.json();
  const latencyMs = elapsed();
  const content = completion?.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new Error("Groq returned no reply");
  const completionTokens = tokenCount(completion.usage?.completion_tokens);
  const telemetry: InteractiveTelemetry = {
    provider: "groq",
    model: typeof completion.model === "string" && completion.model ? completion.model : GROQ_MODEL,
    latencyMs,
    promptTokens: tokenCount(completion.usage?.prompt_tokens),
    completionTokens,
    totalTokens: tokenCount(completion.usage?.total_tokens),
    tokensPerSec: completionTokens === null ? null : Math.round(completionTokens * 10000 / latencyMs) / 10,
  };
  return { content, telemetry };
}
