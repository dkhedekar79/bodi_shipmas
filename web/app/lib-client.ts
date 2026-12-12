"use client";
// Client-side API helpers. Web token lives in sessionStorage only; never in URLs or logs.

export interface PubSession { id: string; task: string; duration: number; status: "active" | "break" | "completed" | "stopped"; startedAt: string; endsAt: string; }
export interface PubEvent { eventId: string; type: string; data: Record<string, unknown>; occurredAt: string; receivedAt: string; }
export interface Conns { extensionConnected: boolean; extensionPaired: boolean; visionEnabled: boolean; visionCalibrated?: boolean; phoneVerified: boolean; phonePending: boolean; phoneLast4: string | null; phoneChannel?: "messages" | "whatsapp" | null; }
export type PlannerEngine = "elevenlabs" | "groq" | "nebius" | "rules";
export const plannerNames: Record<PlannerEngine, string> = { elevenlabs: "ElevenLabs", groq: "Groq", nebius: "Nebius Token Factory", rules: "Rule-based planner" };
export interface Status {
  database: "supabase" | "memory"; aiPlanner: PlannerEngine; webPlanner?: PlannerEngine; liveMessaging: boolean; inboundSms: boolean;
  messagingChannels?: { messages: boolean; whatsapp: boolean }; extensionZip: string;
}

const KEY = "bodi.live";
export interface Stored { token: string; sessionId: string; pairingCode?: string; pairingExpiresAt?: string; }
export const store = {
  get(): Stored | null { try { return JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch { return null; } },
  set(v: Stored) { sessionStorage.setItem(KEY, JSON.stringify(v)); },
  clear() { sessionStorage.removeItem(KEY); },
};

export class ApiError extends Error { constructor(public status: number, public code: string, msg?: string) { super(msg || code); } }

export async function api<T>(path: string, opts: { method?: string; token?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method || "GET",
    headers: { ...(opts.body !== undefined ? { "content-type": "application/json" } : {}), ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    cache: "no-store",
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, j.error || "error", j.message);
  return j as T;
}

export const uuid = () => crypto.randomUUID();
export const event = (token: string, type: string, data: Record<string, unknown> = {}) =>
  api("/api/events", { method: "POST", token, body: { eventId: uuid(), type, occurredAt: new Date().toISOString(), data } });

export function fmt(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60), r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export function describe(e: { type: string; data: Record<string, unknown> }): string {
  const d = e.data as Record<string, any>;
  switch (e.type) {
    case "session_started": return `Focus started: ${d.task} (${d.duration} min)`;
    case "browser_distraction": return `Drifted to ${d.domain}`;
    case "attention_drift": return "Vision noticed time away from the screen";
    case "phone_detected": return `Possible phone in view (${Math.round((d.confidence ?? 0) * 100)}% confidence, ${d.duration}s)`;
    case "user_refocused": return "Back on task";
    case "break_started": return `Break started (${d.duration} min)`;
    case "break_ended": return "Break over";
    case "session_completed": return "Focus block complete";
    case "session_stopped": return "Session stopped";
    case "command_executed": return "Extension ran a command";
    case "command_queued": return d.type === "agent_task" ? `Request sent to your laptop (via ${d.source === "sms" ? "text" : "web control"})` : `Command queued: ${d.type} (via ${d.source === "sms" ? "text" : "web control"})`;
    case "command_acked": return `Command ${d.type} ${d.status}${d.error ? `: ${d.error}` : ""}`;
    case "reminder": return `Reminder ${d.delivery === "sent" ? "texted" : d.delivery === "failed" ? "failed to send" : "(simulated, not texted)"}: "${d.text}"`;
    case "extension_paired": return "Browser extension paired";
    case "extension_disconnected": return "Browser extension disconnected";
    case "phone_verified": return "Phone verified for reminders";
    case "vision_calibrated": return "Bodi Vision calibrated";
    case "phone_disconnected": return "Phone disconnected";
    case "sms_received": return "Text received";
    case "sms_error": return `Couldn’t handle a text: ${d.error}`;
    case "agent_reply": {
      const engine: unknown = d.engine;
      const label = engine === "elevenlabs" || engine === "groq" ? ` [${plannerNames[engine]}]` : engine === "rules" ? " [simulated, rule-based]" : "";
      return `Bodi did it${d.source === "sms" ? " (texted back)" : ""}: ${d.reply}${label}`;
    }
    default: return e.type;
  }
}

export interface Telemetry { provider: string; model: string | null; latencyMs: number; promptTokens: number | null; completionTokens: number | null; totalTokens: number | null; tokensPerSec: number | null; }
export interface PlanResponse {
  ok: boolean; command?: { type: string; payload: Record<string, any> }; clarification?: string;
  engine: PlannerEngine; simulated: boolean; telemetry: Telemetry | null; fallbackReason?: string; fallbackDetail?: string;
}
