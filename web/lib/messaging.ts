import "server-only";
import { createHmac } from "crypto";
import { safeEqual } from "./auth";
import type { MessagingChannel, MessagingIdentity } from "./db";

// Replaceable Linq adapter: send(to, text), verifyWebhook(rawBody, headers), parseInbound(event).
const LINQ_BASE = process.env.LINQ_BASE_URL || "https://api.linqapp.com/api/partner";
const WHATSAPP_BASE = "https://whatsapp.messages.api.linqapp.com/v1";

export function liveMessaging(): boolean {
  return process.env.LIVE_MESSAGING === "true" && !!process.env.LINQ_API_KEY;
}
export function webhookConfigured(): boolean { return !!process.env.LINQ_WEBHOOK_SECRET; }

export function whatsappEnabled(): boolean {
  return process.env.LIVE_MESSAGING === "true" &&
    !!(process.env.LINQ_WHATSAPP_API_KEY && process.env.LINQ_WHATSAPP_WEBHOOK_SECRET && toE164(process.env.LINQ_WHATSAPP_NUMBER));
}

export function messagingNumbers() {
  return {
    messages: liveMessaging() && webhookConfigured() ? toE164(process.env.LINQ_PHONE_NUMBER) : null,
    whatsapp: whatsappEnabled() ? toE164(process.env.LINQ_WHATSAPP_NUMBER) : null,
  };
}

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

export async function replyInChat(channel: MessagingChannel, chatId: string, text: string, eventId?: string) {
  const path = `chats/${encodeURIComponent(chatId)}/messages`;
  const key = eventId ? `bodi-${eventId}` : undefined;
  if (channel === "messages") return sendMessage(path, text, undefined, key);
  if (!whatsappEnabled()) return { ok: false, error: "whatsapp_disabled" };
  try {
    const response = await fetch(`${WHATSAPP_BASE}/${path}`, {
      method: "POST", signal: AbortSignal.timeout(8000), redirect: "error",
      headers: {
        "content-type": "application/json", authorization: `Bearer ${process.env.LINQ_WHATSAPP_API_KEY}`,
        ...(key && { "Idempotency-Key": key }),
      },
      body: JSON.stringify({ parts: [{ type: "text", body: text }] }),
    });
    return response.ok ? { ok: true } : { ok: false, error: `provider_${response.status}` };
  } catch (error) { return { ok: false, error: (error as Error).name }; }
}

/**
 * Show "typing…" in the chat straight away, so a text that needs the AI or Chrome doesn't sit on
 * "Delivered" while Bodi works. WhatsApp marks the message read and types; iMessage types (Linq
 * ignores it on SMS/RCS). Best effort: never throws, and the next message clears it.
 */
export async function showTyping(channel: MessagingChannel, chatId: string): Promise<void> {
  const chat = encodeURIComponent(chatId);
  try {
    if (channel === "whatsapp") {
      if (!whatsappEnabled()) return;
      await fetch(`${WHATSAPP_BASE}/chats/${chat}/read`, {
        method: "POST", signal: AbortSignal.timeout(4000), redirect: "error",
        headers: { "content-type": "application/json", authorization: `Bearer ${process.env.LINQ_WHATSAPP_API_KEY}` },
        body: JSON.stringify({ typing: true }),
      });
    } else {
      if (!liveMessaging()) return;
      await fetch(`${LINQ_BASE}/v3/chats/${chat}/typing`, {
        method: "POST", signal: AbortSignal.timeout(4000), redirect: "error",
        headers: { authorization: `Bearer ${process.env.LINQ_API_KEY}` },
      });
    }
  } catch { /* cosmetic: the reply still goes */ }
}

// Linq signs deliveries Standard Webhooks style: HMAC-SHA256 over "id.timestamp.body" with the
// base64 key after "whsec_", sent as "v1,<base64>". Older subscriptions and copy-pasted secrets vary,
// so we also accept the legacy X-Webhook-* headers, "timestamp.body", hex digests, raw-text keys,
// millisecond timestamps and several comma-separated secrets. Every variant is still an HMAC check.
const TOLERANCE_S = 300;

function header(headers: Headers, name: string) {
  return headers.get(`webhook-${name}`) ?? headers.get(`x-webhook-${name}`) ?? headers.get(`svix-${name}`);
}

function secretKeys(secret: string | undefined): Buffer[] {
  const keys: Buffer[] = [];
  for (const raw of (secret ?? "").split(",")) {
    const value = raw.trim().replace(/^["']|["']$/g, "");
    if (!value) continue;
    const bare = value.replace(/^whsec_/, "");
    if (/^[A-Za-z0-9+/=_-]+$/.test(bare)) {
      const decoded = Buffer.from(bare.replace(/-/g, "+").replace(/_/g, "/"), "base64");
      if (decoded.length >= 16) keys.push(decoded);
    }
    keys.push(Buffer.from(bare, "utf8"), Buffer.from(value, "utf8"));
  }
  return keys;
}

function signatureValues(sig: string): string[] {
  // "v1,<sig> v1,<sig2>", "v1=<sig>", "sha256=<sig>" or a bare value. Signatures never contain "," or spaces.
  return sig.split(/[\s,]+/).map((part) => part.replace(/^(?:v\d|sha256|t)=/, "")).filter(Boolean);
}

function timestampOk(ts: string | null): boolean {
  if (!ts || !/^\d{1,13}$/.test(ts)) return false;
  let t = Number(ts);
  if (t > 1e12) t /= 1000; // milliseconds
  return Math.abs(Date.now() / 1000 - t) <= TOLERANCE_S;
}

/** Why a signature failed, with no secret material: for diagnostics only. */
export function webhookFailureReason(headers: Headers, secret: string | undefined): string {
  if (!secretKeys(secret).length) return "no_secret";
  if (!header(headers, "signature")) return "headers_missing";
  if (!timestampOk(header(headers, "timestamp"))) return "timestamp_out_of_range";
  return "mismatch";
}

export function verifyWebhook(rawBody: string, headers: Headers, secret: string | undefined): boolean {
  const id = header(headers, "id"), ts = header(headers, "timestamp"), sig = header(headers, "signature");
  if (!sig || !ts || !timestampOk(ts)) return false;
  const signed = [id ? `${id}.${ts}.${rawBody}` : null, `${ts}.${rawBody}`].filter((v): v is string => !!v);
  const given = signatureValues(sig);
  for (const key of secretKeys(secret)) {
    for (const content of signed) {
      const mac = createHmac("sha256", key).update(content).digest();
      const forms = [mac.toString("base64"), mac.toString("hex"), mac.toString("base64url")];
      if (given.some((g) => forms.some((f) => safeEqual(g, f) || safeEqual(g.toLowerCase(), f)))) return true;
    }
  }
  return false;
}

type LinqTextPart = { type?: string; value?: unknown };
type WebhookEvent = {
  api_version?: string; webhook_version?: string; event_type?: string; event_id?: string;
  data?: {
    id?: string; direction?: string;
    chat?: { id?: string; is_group?: boolean; owner_handle?: { handle?: string } };
    sender_handle?: { handle?: string };
    parts?: LinqTextPart[];
    chat_id?: string; from?: string; is_from_me?: boolean; is_group?: boolean;
    from_handle?: { handle?: string };
    recipient_handle?: { handle?: string }; recipient_phone?: string;
    message?: { id?: string; parts?: LinqTextPart[] };
  };
};
const whatsappId = /^[a-z\d][a-z\d._:-]{0,179}$/i;
export type Inbound = MessagingIdentity & { eventId: string; messageId: string; recipient: string | null; text: string };
/** The event type of a Linq delivery, wherever the envelope keeps it (for logging unrecognised events). */
export function linqEventType(value: unknown): string | null {
  const e = unwrapLinq(value);
  const t = e?.event_type ?? e?.type ?? (typeof e?.event === "string" ? e.event : undefined);
  return typeof t === "string" ? t.replace(/[^\w.:-]/g, "").slice(0, 60) : null;
}

type LinqEnvelope = WebhookEvent & { type?: string; event?: unknown; payload?: unknown };
/** Linq sends the envelope at the top level; tolerate wrappers ({event: …}, {payload: …}, arrays of one). */
function unwrapLinq(value: unknown): LinqEnvelope | null {
  let v = Array.isArray(value) && value.length === 1 ? value[0] : value;
  for (let i = 0; i < 2 && v && typeof v === "object"; i++) {
    const o = v as LinqEnvelope;
    if (o.event_type || o.type || o.data) return o;
    const inner = (o.event && typeof o.event === "object" ? o.event : o.payload) as unknown;
    if (!inner || typeof inner !== "object") break;
    v = inner;
  }
  return v && typeof v === "object" ? (v as LinqEnvelope) : null;
}

const linqRef = /^[\w.:-]{1,128}$/;
export function parseInbound(value: unknown): Inbound | null {
  const event = unwrapLinq(value);
  const data = event?.data;
  if (!event || !data || linqEventType(event) !== "message.received") return null;
  // Shape decides the version (2026-02-03: data.parts / data.sender_handle; 2025-01-01: data.message.parts / data.from).
  const legacy = event.webhook_version === "2025-01-01" || (!Array.isArray(data.parts) && !!data.message);
  if (legacy ? data.is_from_me === true || data.is_group === true :
    data.direction === "outbound" || data.chat?.is_group === true || (data.sender_handle as { is_me?: boolean } | undefined)?.is_me === true) return null;
  const chatId = legacy ? data.chat_id : data.chat?.id;
  const id = legacy ? data.message?.id : data.id;
  const eventId = event.event_id ?? id;
  const from = legacy ? data.from_handle?.handle ?? data.from : data.sender_handle?.handle;
  const parts = legacy ? data.message?.parts : data.parts;
  if (typeof eventId !== "string" || !linqRef.test(eventId) || typeof id !== "string" || !linqRef.test(id) ||
      typeof chatId !== "string" || !linqRef.test(chatId) || typeof from !== "string" || !Array.isArray(parts)) return null;
  const phone = toE164(from);
  const address = phone ?? (/^[^\s@]{1,100}@[^\s@]{1,150}$/.test(from) ? from.toLowerCase() : null);
  if (!address) return null;
  const text = parts.map((part) => part?.type === "text" && typeof part.value === "string" ? part.value : "")
    .filter(Boolean).join("\n").trim().slice(0, 1000);
  return text ? {
    channel: "messages", eventId, messageId: id, chatId, address, phone, text,
    recipient: toE164(legacy ? data.recipient_handle?.handle ?? data.recipient_phone : data.chat?.owner_handle?.handle),
  } : null;
}

/** Resolve the destination when a signed delivery omits or disagrees with the chat's line. */
export async function isLinqDirectChatFor(chatId: string, line: string, sender: string): Promise<boolean> {
  const response = await fetch(`${LINQ_BASE}/v3/chats/${encodeURIComponent(chatId)}`, {
    headers: { authorization: `Bearer ${process.env.LINQ_API_KEY}` },
    signal: AbortSignal.timeout(4000),
    redirect: "error",
  });
  if (response.status === 429 || response.status >= 500) throw new Error(`Linq chat lookup HTTP ${response.status}`);
  if (!response.ok) return false;
  const body = await response.json();
  const chat = body.chat ?? body;
  if (chat.is_group !== false || !Array.isArray(chat.handles)) return false;
  const handles: { handle?: string; is_me?: boolean }[] = chat.handles;
  return handles.some(handle => handle.is_me === true && toE164(handle.handle) === line) &&
    handles.some(handle => handle.is_me !== true && (toE164(handle.handle) ?? handle.handle?.toLowerCase()) === sender);
}

type WhatsAppEvent = {
  id?: string; type?: string;
  data?: {
    chat_id?: string; customer?: string; customer_kind?: string;
    message?: { id?: string; chat_id?: string; direction?: string; from?: string; parts?: { type?: string; body?: unknown }[] };
  };
};

export function parseWhatsAppInbound(value: unknown): Inbound | null {
  const event = value as WhatsAppEvent | null;
  const data = event?.data;
  const message = data?.message;
  if (event?.type !== "message.received" || message?.direction !== "inbound" ||
      typeof event.id !== "string" || !whatsappId.test(event.id) ||
      typeof message.id !== "string" || !whatsappId.test(message.id) ||
      typeof data?.chat_id !== "string" || !whatsappId.test(data.chat_id) ||
      data.chat_id !== message.chat_id || typeof data.customer !== "string" ||
      !data.customer || data.customer.length > 254 || !Array.isArray(message.parts)) return null;
  const text = message.parts.map(part => part?.type === "text" && typeof part.body === "string" ? part.body : "")
    .filter(Boolean).join("\n").trim().slice(0, 1000);
  return text ? {
    channel: "whatsapp", eventId: event.id, messageId: message.id, chatId: data.chat_id, address: data.customer,
    phone: data.customer_kind === "phone_number" ? toE164(data.customer) : null, recipient: toE164(message.from), text,
  } : null;
}

export function toE164(s: unknown): string | null {
  if (typeof s !== "string") return null;
  let d = s.replace(/[\s()\-.]/g, "");
  if (/^07\d{9}$/.test(d)) d = "+44" + d.slice(1); // UK mobile convenience
  if (/^00\d+$/.test(d)) d = "+" + d.slice(2);
  return /^\+[1-9]\d{7,14}$/.test(d) ? d : null;
}
