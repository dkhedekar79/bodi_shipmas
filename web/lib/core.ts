import "server-only";
import { randomUUID, createHash } from "crypto";
import { bearer, sha256 } from "./auth";
import { db, SessionRow, ConnectionRow, EventRow } from "./db";
import { HttpError } from "./http";
import { liveMessaging, replyInChat, send, whatsappEnabled } from "./messaging";

export type Role = "web" | "extension";
export interface Auth { role: Role; session: SessionRow; connection?: ConnectionRow; user?: import("./db").UserRow; }

export const HEARTBEAT_TIMEOUT_MS = 45_000;
export const REMINDER_COOLDOWN_S = 45;
export const REMINDER_CAP = 20;

export async function authenticate(req: Request, need?: Role): Promise<Auth> {
  const tok = bearer(req);
  if (!tok) {
    // Signed-in website: the login cookie stands in for the web token of the user's workspace session.
    if (need === "extension") throw new HttpError(401, "missing_token");
    const { userFromRequest, workspace } = await import("./accounts");
    const user = await userFromRequest(req);
    if (!user) throw new HttpError(401, "missing_token");
    return { role: "web", session: await workspace(user), user };
  }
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
export async function notify(sessionId: string, kind: string, text: string, connectionId?: string, deliveryId?: string) {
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
  const channel = phone.messaging_channel, chatId = phone.messaging_chat_id;
  const deliver = () => channel && chatId
    ? replyInChat(channel, chatId, text, deliveryId)
    : send(phone.phone_e164!, text);
  let r = await deliver();
  // Retry a transient transport failure only for idempotent chat sends.
  if (!r.ok && channel && chatId && deliveryId && !/^provider_4/.test(r.error ?? "")) r = await deliver();
  await db().recordWebhook("outbound", r.ok ? "sent" : `failed:${r.error ?? "unknown"}`).catch(() => undefined);
  await feed(sessionId, "reminder", { kind, text, connectionId, delivery: r.ok ? "sent" : "failed", error: r.ok ? undefined : r.error });
  return r;
}

/** Gap before the next nudge grows while the person keeps ignoring them: 45s, then 2 min, then 5 min. */
export function nudgeGapSeconds(count: number) {
  return count < 2 ? REMINDER_COOLDOWN_S : count < 4 ? 120 : 300;
}

// Several lines per level, walked through by count so the same line never repeats back to back.
// "drift" is only sent for a head craned down (looking sideways never counts).
const NUDGES: Record<"drift" | "phone" | "tab", string[][]> = {
  drift: [
    ["Head's been down a while. Still on {task}?", "Chin up 👀 {task}, {mins} min in.", "Looking down at something? Back to {task}.",
      "Quick check: you good? {task} is waiting on screen.", "Eyes up, you're {mins} min into {task}."],
    ["You've been heads-down away from the screen for a bit. Two minutes back on {task}?", "{task} is still open. Sit up and give it one more push?",
      "Neck break or phone break? Either way, {task} misses you.", "Let's get back to {task}. Even 5 focused minutes counts.", "Still looking down. Want to reset with a quick stretch, then {task}?"],
    ["You've been off for {mins} min. Want a proper 5 min break instead? Just text me \"break\".", "Real talk: {task} needs you back, or text \"break\" and rest properly.",
      "I'll keep checking in until you're back on {task}. Text \"break\" if you need one.", "This one's firmer: head up, back to {task}."],
  ],
  phone: [
    ["Phone in hand? {task} can wait two minutes.", "Put the phone down for a bit? You're {mins} min into {task}.", "Quick nudge: back to {task}.",
      "Caught you scrolling 👀 {task} is right there.", "Phone face down, {task} face up?"],
    ["Your phone's been up for a bit. Lock it and return to {task}?", "Still on the phone. {task} is {mins} min in and going well.", "Phone down, {task} back up. Two minutes is all it takes.",
      "Whatever it is can wait till your break. Back to {task}?", "Flip it over and put it out of reach. {task} time."],
    ["You've been on your phone a while. Text \"break\" for a 5 min pause, or put it away and get back to {task}.", "This is the firmer one: {task} needs you back now.",
      "I'll keep nudging until you're back on {task}. Or text \"break\".", "Phone's winning right now. Let's flip that: back to {task}."],
  ],
  tab: [
    ["That tab isn't {task}. Want to switch back?", "Off-task page open. {task} is {mins} min in.", "Back to your working tab for {task}?", "Little detour? {task} is one tab away."],
    ["That's a distraction tab. Close it and go back to {task}?", "Still on the off-task page. Two minutes to switch?", "{task} is where you want to be. Switch tabs?", "Close it, you can come back on your break."],
    ["You've been off task for {mins} min. Close that tab and text me when you're back.", "I'm blocking more if this keeps up. Back to {task} now?", "Last nudge for a while: {task} needs you. Text \"break\" to pause."],
  ],
};

function nudgeText(s: SessionRow, count: number, kind: string) {
  const family = kind === "phone_detected" ? "phone" : kind === "browser_distraction" ? "tab" : "drift";
  const level = count < 2 ? 0 : count < 4 ? 1 : 2;
  const mins = Math.max(1, Math.round((Date.now() - Date.parse(s.started_at)) / 60_000));
  const task = s.task.length > 60 ? `${s.task.slice(0, 57)}…` : s.task;
  const lines = NUDGES[family][level];
  // Each session starts at a different line, then steps through them, so texts vary and never repeat back to back.
  const seed = [...s.id].reduce((a, c) => a + c.charCodeAt(0), 0);
  return lines[(seed + count) % lines.length].replace("{task}", task).replace("{mins}", String(mins));
}

/** Distraction nudge: escalating, varied, backed off while ignored, and silent during a break. */
export async function maybeDistractionReminder(s: SessionRow, kind: string) {
  if (s.status !== "active") return; // no nudges during a break or after the session ends
  const now = new Date();
  const before = new Date(now.getTime() - nudgeGapSeconds(s.reminder_count) * 1000).toISOString();
  if (await db().claimReminder(s.id, now.toISOString(), before, REMINDER_CAP)) {
    await notify(s.id, kind, nudgeText(s, s.reminder_count, kind));
    return;
  }
  // Held back: say why, so the Vision screen shows it instead of silence.
  const reason = s.reminder_count >= REMINDER_CAP ? "cap_reached" : "cooldown";
  await feed(s.id, "reminder", { kind, delivery: "held", reason, waitSeconds: nudgeGapSeconds(s.reminder_count) });
}

export const BREAK_TEXT = "Focus block complete. Take five minutes for water, a stretch or a walk.";

import type { CommandRow } from "./db";
export const publicCommand = (c: CommandRow) => ({ id: c.id, type: c.type, payload: c.payload, status: c.status, source: c.source, createdAt: c.created_at, expiresAt: c.expires_at });
