import "server-only";
import { createHmac } from "crypto";
import { safeEqual } from "./auth";

// Replaceable Linq adapter: send(to, text), verifyWebhook(rawBody, headers), parseInbound(event).
const LINQ_BASE = process.env.LINQ_BASE_URL || "https://api.linqapp.com/api/partner";

export function liveMessaging(): boolean {
  return process.env.LIVE_MESSAGING === "true" && !!process.env.LINQ_API_KEY;
}
export function webhookConfigured(): boolean { return !!process.env.LINQ_WEBHOOK_SECRET; }

export async function send(to: string, text: string): Promise<{ ok: boolean; id?: string; error?: string }> {
  if (!liveMessaging()) return { ok: false, error: "live_messaging_disabled" };
  try {
    const res = await fetch(`${LINQ_BASE}/v3/messages`, {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.LINQ_API_KEY}` },
      body: JSON.stringify({ to: [to], message: { parts: [{ type: "text", value: text }] } }),
    });
    if (!res.ok) return { ok: false, error: `provider_${res.status}` };
    const j = await res.json().catch(() => ({}));
    return { ok: true, id: j?.id ?? j?.message?.id };
  } catch (e) { return { ok: false, error: (e as Error).name }; }
}

/** Standard-webhooks style HMAC-SHA256 verification as documented by Linq. */
export function verifyWebhook(rawBody: string, headers: Headers): boolean {
  const secret = process.env.LINQ_WEBHOOK_SECRET;
  if (!secret) return false;
  const id = headers.get("webhook-id"), ts = headers.get("webhook-timestamp"), sig = headers.get("webhook-signature");
  if (!id || !ts || !sig) return false;
  const t = Number(ts);
  if (!Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${ts}.${rawBody}`).digest("base64");
  return sig.split(" ").some((part) => {
    const [v, s] = part.split(",");
    return v === "v1" && !!s && safeEqual(s, expected);
  });
}

export interface Inbound { messageId: string; from: string; text: string; }
export function parseInbound(evt: any): Inbound | null {
  if (!evt || evt.event_type !== "message.received") return null;
  const d = evt.data || {};
  const id = d.id ?? d.message?.id;
  const from = d.sender_handle?.handle ?? d.from;
  const parts = d.parts ?? d.message?.parts ?? [];
  const text = Array.isArray(parts) ? parts.filter((p: any) => p?.type === "text").map((p: any) => String(p.value ?? "")).join(" ") : "";
  if (!id || !from) return null;
  return { messageId: String(id), from: String(from), text: text.slice(0, 1000) };
}

export function toE164(s: unknown): string | null {
  if (typeof s !== "string") return null;
  let d = s.replace(/[\s()\-.]/g, "");
  if (/^07\d{9}$/.test(d)) d = "+44" + d.slice(1); // UK mobile convenience
  if (/^00\d+$/.test(d)) d = "+" + d.slice(2);
  return /^\+[1-9]\d{7,14}$/.test(d) ? d : null;
}
