// Server-only Nebius Token Factory adapter (modelled on nerdconf/shipmas-starter nebius-open).
// Never import from a "use client" file: it reads NEBIUS_API_KEY.
import { validateCommand, type Command, type PlanResult } from "./planner";

export const NEBIUS_DEFAULT_BASE_URL = "https://api.tokenfactory.nebius.com/v1";
export const NEBIUS_DEFAULT_MODEL = "zai-org/GLM-5.4";
const PLACEHOLDERS = new Set(["", "your-nebius-api-key", "your-active-nebius-model-id"]);

export interface NebiusConfig { apiKey: string; baseURL: string; model: string; }
export interface NebiusTelemetry {
  provider: "nebius-token-factory";
  model: string;                 // model name reported by the API response
  latencyMs: number;             // measured wall-clock time of the HTTP call
  promptTokens: number | null;   // only from API `usage`; never estimated
  completionTokens: number | null;
  totalTokens: number | null;
  tokensPerSec: number | null;
}
export class NebiusError extends Error {
  constructor(public code: "not_configured" | "http_error" | "credits_exhausted" | "timeout" | "malformed_output" | "network_error", message: string, public telemetry?: NebiusTelemetry) {
    super(message);
  }
}

export function getNebiusConfig(env: Record<string, string | undefined> = process.env): NebiusConfig | null {
  const apiKey = (env.NEBIUS_API_KEY || "").trim();
  if (PLACEHOLDERS.has(apiKey)) return null;
  const configuredModel = (env.NEBIUS_MODEL_ID || "").trim();
  const model = PLACEHOLDERS.has(configuredModel) ? NEBIUS_DEFAULT_MODEL : configuredModel;
  return { apiKey, model, baseURL: (env.NEBIUS_BASE_URL || NEBIUS_DEFAULT_BASE_URL).trim().replace(/\/+$/, "") };
}

export const PLANNER_SYSTEM_PROMPT = `You are Bodi, a focus coach. Convert the user's message into exactly one allowed command.
Return JSON only, no prose, no code fences: {"type": "...", "payload": {...}} or {"clarification": "..."}.
For revision or work setup, choose setup_workspace with a specific, actionable outline and default to 25 minutes if unspecified.
If previousPlan is present and the user requests a change, revise that plan and keep the parts they did not change.
Allowed types:
- setup_workspace: {"task": string <=160 chars, "duration": integer 1-90, "urls": up to 3 https links on docs.new, docs.google.com or en.wikipedia.org, "outline": up to 6 short strings}
- start_focus: {"task": string, "duration": integer 1-90}
- start_break: {"duration": integer 1-30}
- stop_focus: {}
Do not execute code or claim anything was done. If the request is ambiguous or unsafe, return a clarification.`;

const responseFormat = {
  type: "json_schema",
  json_schema: {
    name: "bodi_plan",
    schema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["setup_workspace", "start_focus", "start_break", "stop_focus"] },
        payload: {
          type: "object",
          properties: {
            task: { type: "string" },
            duration: { type: "integer" },
            urls: { type: "array", items: { type: "string" } },
            outline: { type: "array", items: { type: "string" } },
          },
          additionalProperties: false,
        },
        clarification: { type: "string" },
      },
      additionalProperties: false,
    },
  },
};

/** Parse model text into a validated PlanResult; throws NebiusError("malformed_output"). */
export function parseModelOutput(text: string): PlanResult {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = cleaned.indexOf("{"), end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new NebiusError("malformed_output", "Model did not return a JSON object.");
  let obj: unknown;
  try { obj = JSON.parse(cleaned.slice(start, end + 1)); } catch { throw new NebiusError("malformed_output", "Model returned invalid JSON."); }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new NebiusError("malformed_output", "Model output is not an object.");
  const o = obj as Record<string, unknown>;
  if (typeof o.clarification === "string" && o.clarification.trim()) return { ok: false, clarification: o.clarification.trim().slice(0, 300) };
  try { return { ok: true, command: validateCommand(o.type, o.payload) }; }
  catch (e) { throw new NebiusError("malformed_output", `Model command failed validation: ${String(e)}`); }
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

export async function planWithNebius(
  text: string,
  contextTask: string | undefined,
  opts: {
    env?: Record<string, string | undefined>; fetchImpl?: typeof fetch; timeoutMs?: number;
    now?: () => number; previousPlan?: Command;
  } = {},
): Promise<{ result: PlanResult; telemetry: NebiusTelemetry }> {
  const cfg = getNebiusConfig(opts.env);
  if (!cfg) throw new NebiusError("not_configured", "NEBIUS_API_KEY is not set.");
  const f = opts.fetchImpl ?? fetch;
  const now = opts.now ?? (() => performance.now());
  const started = now();
  let res: Response;
  try {
    res = await f(`${cfg.baseURL}/chat/completions`, {
      method: "POST",
      signal: AbortSignal.timeout(opts.timeoutMs ?? 12_000),
      redirect: "error",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0,
        max_tokens: cfg.model === NEBIUS_DEFAULT_MODEL ? 1200 : 400,
        ...(cfg.model === NEBIUS_DEFAULT_MODEL && { reasoning_effort: "none", response_format: responseFormat }),
        messages: [
          { role: "system", content: PLANNER_SYSTEM_PROMPT },
          { role: "user", content: JSON.stringify({
            message: text.slice(0, 500), currentTask: contextTask?.slice(0, 200) ?? null,
            previousPlan: opts.previousPlan,
          }) },
        ],
      }),
    });
  } catch (e) {
    const name = (e as Error)?.name;
    throw new NebiusError(name === "TimeoutError" || name === "AbortError" ? "timeout" : "network_error", `Nebius request failed (${name}).`);
  }
  const latencyMs = Math.max(1, Math.round(now() - started));
  if (res.status === 402) {
    const error = await res.json().catch(() => null);
    if (error?.error?.code === "credit_balance_exhausted") {
      throw new NebiusError("credits_exhausted", "Nebius Token Factory credits are exhausted.");
    }
  }
  if (!res.ok) throw new NebiusError("http_error", `Nebius HTTP ${res.status}.`);
  let data: { model?: string; usage?: Record<string, unknown>; choices?: Array<{ message?: { content?: string } }> };
  try { data = await res.json(); } catch { throw new NebiusError("malformed_output", "Nebius response was not JSON."); }
  const completionTokens = num(data.usage?.completion_tokens);
  const telemetry: NebiusTelemetry = {
    provider: "nebius-token-factory",
    model: typeof data.model === "string" && data.model ? data.model : cfg.model,
    latencyMs,
    promptTokens: num(data.usage?.prompt_tokens),
    completionTokens,
    totalTokens: num(data.usage?.total_tokens),
    tokensPerSec: completionTokens ? Number(((completionTokens / latencyMs) * 1000).toFixed(1)) : null,
  };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) throw new NebiusError("malformed_output", "Nebius returned no message content.", telemetry);
  try { return { result: parseModelOutput(content), telemetry }; }
  catch (e) { if (e instanceof NebiusError) e.telemetry = telemetry; throw e; }
}
