import "server-only";
import { randomUUID, createHash } from "crypto";
import { bearer, sha256 } from "./auth";
import { db, SessionRow, ConnectionRow, EventRow } from "./db";
import { HttpError } from "./http";
import { liveMessaging, replyInChat, send, whatsappEnabled } from "./messaging";

export type Role = "web" | "extension";
export interface Auth { role: Role; session: SessionRow; connection?: ConnectionRow; }

export const HEARTBEAT_TIMEOUT_MS = 45_000;
export const REMINDER_COOLDOWN_S = 45;
export const REMINDER_CAP = 20;

export async function authenticate(req: Request, need?: Role): Promise<Auth> {
  const tok = bearer(req);
  if (!tok) throw new HttpError(401, "missing_token");
  const h = sha256(tok);
  const now = new Date().toISOString();
  let auth: Auth | null = null;
  if (tok.startsWith("bw_")) {
    const s = await db().sessionByWebHash(h);
    if (s) auth = { role: "web", session: s };
  } else if (tok.startsWith("be_")) {
    const c = await db().connectionByTokenHash(h);
    if (c && !c.revoked_at && c.device === "extension") {
      const s = await db().sessionById(c.session_id);
      if (s) auth = { role: "extension", session: s, connection: c };
    }
  }
  if (!auth || auth.session.expires_at < now) throw new HttpError(401, "invalid_or_expired_token");
  if (need && auth.role !== need) throw new HttpError(403, "wrong_role");
  return auth;
}

export function publicSession(s: SessionRow) {
  return { id: s.id, task: s.task, duration: s.duration, status: s.status, startedAt: s.started_at, endsAt: s.ends_at };
}

export function activeExtension(conns: ConnectionRow[]) {
  return conns.find((c) => c.device === "extension" && !c.revoked_at) || null;
}

export function connectionState(conns: ConnectionRow[], events: { type: string }[] = []) {
  const ext = activeExtension(conns);
  const alive = !!ext?.last_seen_at && Date.now() - Date.parse(ext.last_seen_at) < HEARTBEAT_TIMEOUT_MS;
  const phone = conns.find((c) => c.device === "phone" && !c.revoked_at);
  return {
    extensionConnected: alive,
    extensionPaired: !!ext,
    visionEnabled: alive && !!ext?.vision_enabled,
    // true once the extension reported a finished Bodi Vision calibration for this session.
    visionCalibrated: events.some((e) => e.type === "vision_calibrated"),
    phoneVerified: !!(phone?.verified_at && phone?.consent_at),
    phonePending: !!(phone && !phone.verified_at),
    phoneLast4: phone?.verified_at ? phone.phone_e164?.slice(-4) ?? null : null,
    phoneChannel: phone?.verified_at ? phone.messaging_channel ?? "messages" : null,
  };
}

export function publicEvent(e: EventRow) {
  return { eventId: e.event_id, type: e.type, data: e.data, occurredAt: e.occurred_at, receivedAt: e.created_at };
}

/** Server-originated feed entry (reminders, commands, sms). */
export async function feed(sessionId: string, type: string, data: Record<string, unknown>) {
  const now = new Date().toISOString();
  await db().insertEvent({ session_id: sessionId, event_id: randomUUID(), type, data, occurred_at: now });
}

export function uuidFrom(s: string): string {
  const h = createHash("sha256").update(s).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Send a text to the session's verified phone if live; otherwise record a labelled simulation. */
export async function notify(sessionId: string, kind: string, text: string, connectionId?: string) {
  const conns = await db().listConnections(sessionId);
  const phone = conns.find((c) => c.device === "phone" && !c.revoked_at && c.verified_at && c.consent_at &&
    (!connectionId || c.id === connectionId));
  const enabled = phone?.messaging_channel === "whatsapp" ? whatsappEnabled() : liveMessaging();
  if (!phone || !enabled) {
    const reason = !phone ? "no_verified_phone" : "live_messaging_off";
    await db().recordWebhook("outbound", `simulated:${reason}`).catch(() => undefined);
    await feed(sessionId, "reminder", { kind, text, delivery: "simulated", reason });
    return;
  }
  const r = phone.messaging_channel && phone.messaging_chat_id
    ? await replyInChat(phone.messaging_channel, phone.messaging_chat_id, text)
    : await send(phone.phone_e164!, text);
  await db().recordWebhook("outbound", r.ok ? "sent" : `failed:${r.error ?? "unknown"}`).catch(() => undefined);
  await feed(sessionId, "reminder", { kind, text, delivery: r.ok ? "sent" : "failed", error: r.ok ? undefined : r.error });
}

/** Distraction reminder with atomic cooldown + cap (receipt time). */
export async function maybeDistractionReminder(s: SessionRow, kind: string, text: string) {
  if (s.status !== "active") return;
  const now = new Date();
  const before = new Date(now.getTime() - REMINDER_COOLDOWN_S * 1000).toISOString();
  if (await db().claimReminder(s.id, now.toISOString(), before, REMINDER_CAP)) {
    await notify(s.id, kind, text);
    return;
  }
  // Held back: say why, so the Vision screen shows it instead of silence.
  const reason = s.reminder_count >= REMINDER_CAP ? "cap_reached" : "cooldown";
  await feed(s.id, "reminder", { kind, text, delivery: "held", reason });
}

export const BREAK_TEXT = "Focus block complete. Take five minutes for water, a stretch or a walk.";

import type { CommandRow } from "./db";
export const publicCommand = (c: CommandRow) => ({ id: c.id, type: c.type, payload: c.payload, status: c.status, source: c.source, createdAt: c.created_at, expiresAt: c.expires_at });
