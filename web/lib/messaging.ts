import "server-only";
import { createHmac } from "crypto";
import { safeEqual } from "./auth";

// Replaceable Linq adapter: send(to, text), verifyWebhook(rawBody, headers), parseInbound(event).
const LINQ_BASE = process.env.LINQ_BASE_URL || "https://api.linqapp.com/api/partner";

export function liveMessaging(): boolean {
  return process.env.LIVE_MESSAGING === "true" && !!process.env.LINQ_API_KEY;
}
export function webhookConfigured(): boolean { return !!process.env.LINQ_WEBHOOK_SECRET; }

async function sendMessage(path: string, text: string, to?: string, idempotencyKey?: string): Promise<{ ok: boolean; id?: string; error?: string }> {
  if (!liveMessaging()) return { ok: false, error: "live_messaging_disabled" };
  try {
    const res = await fetch(`${LINQ_BASE}/v3/${path}`, {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      redirect: "error",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.LINQ_API_KEY}` },
      body: JSON.stringify({
        ...(to && { to: [to] }),
        message: { parts: [{ type: "text", value: text }], idempotency_key: idempotencyKey },
      }),
    });
    if (!res.ok) return { ok: false, error: `provider_${res.status}` };
    const j = await res.json().catch(() => ({}));
    return { ok: true, id: j?.id ?? j?.message?.id };
  } catch (e) { return { ok: false, error: (e as Error).name }; }
}

export function send(to: string, text: string) { return sendMessage("messages", text, to); }
export function reply(chatId: string, eventId: string, text: string) {
  return sendMessage(`chats/${encodeURIComponent(chatId)}/messages`, text, undefined, `bodi-${eventId}`);
}

/** Standard-webhooks style HMAC-SHA256 verification as documented by Linq. */
export function verifyWebhook(rawBody: string, headers: Headers): boolean {
  const secret = process.env.LINQ_WEBHOOK_SECRET;
  if (!secret) return false;
  const id = headers.get("webhook-id"), ts = headers.get("webhook-timestamp"), sig = headers.get("webhook-signature");
  if (!id || !ts || !/^\d{1,12}$/.test(ts) || !sig) return false;
  const t = Number(ts);
  if (!Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${ts}.${rawBody}`).digest("base64");
  return sig.split(" ").some((part) => {
    const [v, s] = part.split(",");
    return v === "v1" && !!s && safeEqual(s, expected);
  });
}

type WebhookEvent = {
  api_version?: string; webhook_version?: string; event_type?: string; event_id?: string;
  data?: {
    id?: string; direction?: string;
    chat?: { id?: string; is_group?: boolean };
    sender_handle?: { handle?: string };
    parts?: { type?: string; value?: unknown }[];
  };
};
const linqId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
export interface Inbound { eventId: string; messageId: string; chatId: string; from: string; text: string; }
export function parseInbound(value: unknown): Inbound | null {
  const event = value as WebhookEvent | null;
  const data = event?.data;
  if (event?.api_version !== "v3" || event.webhook_version !== "2026-02-03" ||
      event.event_type !== "message.received" || data?.direction !== "inbound" || data.chat?.is_group !== false) return null;
  const { event_id } = event;
  const { id, chat, sender_handle, parts } = data;
  const chatId = chat.id;
  const from = sender_handle?.handle;
  if (typeof event_id !== "string" || !linqId.test(event_id) || typeof id !== "string" || !linqId.test(id) ||
      typeof chatId !== "string" || !linqId.test(chatId) || typeof from !== "string" || !Array.isArray(parts)) return null;
  const text = parts.map((part) => part?.type === "text" && typeof part.value === "string" ? part.value : "")
    .filter(Boolean).join("\n").trim().slice(0, 1000);
  return text ? { eventId: event_id, messageId: id, chatId, from, text } : null;
}

export function toE164(s: unknown): string | null {
  if (typeof s !== "string") return null;
  let d = s.replace(/[\s()\-.]/g, "");
  if (/^07\d{9}$/.test(d)) d = "+44" + d.slice(1); // UK mobile convenience
  if (/^00\d+$/.test(d)) d = "+" + d.slice(2);
  return /^\+[1-9]\d{7,14}$/.test(d) ? d : null;
}
