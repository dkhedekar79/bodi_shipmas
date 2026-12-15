import { db, type SessionRow, type Status } from "@/lib/db";
import { json, HttpError } from "@/lib/http";
import { type Auth, activeExtension, maybeDistractionReminder, notify, BREAK_TEXT, HEARTBEAT_TIMEOUT_MS, uuidFrom } from "@/lib/core";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DOMAIN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const WEB_ALLOWED = new Set(["session_started", "break_started", "break_ended", "session_completed", "session_stopped"]);
const TYPES = new Set(["session_started", "browser_distraction", "phone_detected", "attention_drift", "user_refocused", "break_started", "break_ended", "session_completed", "session_stopped", "heartbeat", "command_executed", "vision_calibrated", "activity"]);

function validateData(type: string, d: Record<string, unknown>): Record<string, unknown> {
  const int = (v: unknown, lo: number, hi: number, name: string) => {
    const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi) throw new HttpError(400, "invalid_data", `${name} out of range`); return n;
  };
  switch (type) {
    case "session_started": {
      const task = typeof d.task === "string" ? d.task.replace(/\s+/g, " ").trim() : "";
      if (!task || task.length > 200) throw new HttpError(400, "invalid_data", "task");
      const duration = int(d.duration, 1, 90, "duration"); if (!Number.isInteger(duration)) throw new HttpError(400, "invalid_data", "duration");
      return { task, duration };
    }
    case "browser_distraction": {
      let domain = typeof d.domain === "string" ? d.domain.toLowerCase().trim() : "";
      domain = domain.replace(/^www\./, "");
      if (!DOMAIN.test(domain)) throw new HttpError(400, "invalid_data", "domain only (no URL)");
      return { domain };
    }
    case "attention_drift":
    case "phone_detected":
      return { confidence: Math.round(int(d.confidence, 0, 1, "confidence") * 100) / 100, duration: Math.round(int(d.duration, 0, 3600, "duration")) };
    case "break_started": return { duration: Math.round(int(d.duration ?? 5, 1, 30, "duration")) };
    case "heartbeat": return { visionEnabled: d.visionEnabled === true, ...(typeof d.visionCalibrated === "boolean" ? { visionCalibrated: d.visionCalibrated } : {}) };
    // Seconds of focus time the extension measured since its last report, by kind.
    case "activity": {
      const out: Record<string, number> = {};
      for (const k of ["working", "distracted", "idle", "away"]) out[k] = Math.round(int(d[k] ?? 0, 0, 3600, k));
      return out;
    }
    case "command_executed": {
      if (typeof d.id !== "string" || d.id.length > 64) throw new HttpError(400, "invalid_data", "id"); return { id: d.id };
    }
    default: return {};
  }
}

export async function applySessionEvent(a: Auth, body: Record<string, unknown>) {
  const { eventId, type, occurredAt } = body as Record<string, string>;
  if (typeof eventId !== "string" || !UUID.test(eventId)) throw new HttpError(400, "invalid_event_id");
  if (typeof type !== "string" || !TYPES.has(type)) throw new HttpError(400, "invalid_type");
  const occ = Date.parse(String(occurredAt));
  const nowMs = Date.now();
  if (!Number.isFinite(occ) || occ > nowMs + 5 * 60_000 || occ < nowMs - 24 * 3600_000) throw new HttpError(400, "invalid_occurred_at");
  const rawData = body.data && typeof body.data === "object" && !Array.isArray(body.data) ? (body.data as Record<string, unknown>) : {};
  const data = validateData(type, rawData);
  const now = new Date(nowMs).toISOString();
  const s = a.session;

  if (a.role === "web") {
    if (!WEB_ALLOWED.has(type)) throw new HttpError(403, "event_not_allowed_for_web");
    // Ending a session must not wait behind an agent command or a pending approval.
    if (type === "session_stopped") {
      if (rawData.startedAt && Date.parse(String(rawData.startedAt)) !== Date.parse(s.started_at)) {
        throw new HttpError(409, "session_changed", "A different session has started.");
      }
      if (s.status !== "active" && s.status !== "break") return json({ ok: true, eventId });
    } else {
      const ext = activeExtension(await db().listConnections(s.id));
      const alive = ext?.last_seen_at && nowMs - Date.parse(ext.last_seen_at) < HEARTBEAT_TIMEOUT_MS;
      if (alive) throw new HttpError(409, "extension_paired_use_commands", "A paired extension owns timer transitions; send a command instead.");
    }
  }

  if (type === "heartbeat") {
    await db().updateConnection(a.connection!.id, { last_seen_at: now, vision_enabled: data.visionEnabled as boolean });
    // Calibration is recorded once per extension connection as an event (deduplicated; no schema change).
    if (data.visionCalibrated === true) {
      await db().insertEvent({ session_id: s.id, event_id: uuidFrom(`vision_calibrated:${a.connection!.id}`), type: "vision_calibrated", data: { source: "extension" }, occurred_at: now });
    }
    return json({ ok: true, eventId });
  }
  if (a.connection) await db().updateConnection(a.connection.id, { last_seen_at: now });

  // Record an elapsed focus timer on its next transition, even if the user starts
  // a new timer or presses stop just after the deadline instead of taking a break.
  const score = WEB_ALLOWED.has(type) ? completedLockIn(s, Math.min(occ, nowMs)) : {};
  const inserted = await db().insertEvent({ session_id: s.id, event_id: eventId, type, data: { ...data, ...score, source: a.role }, occurred_at: new Date(occ).toISOString() });
  if (!inserted) return json({ ok: true, eventId, duplicate: true });

  const set = (patch: Record<string, unknown>, notStatus?: Status) => db().updateSession(s.id, patch, notStatus);
  switch (type) {
    case "session_started": {
      const d = data as { task: string; duration: number };
      const backFromBreak = s.status === "break";
      await set({ task: d.task, duration: d.duration, status: "active", started_at: now, ends_at: new Date(nowMs + d.duration * 60_000).toISOString(), last_reminder_at: null, reminder_count: 0 });
      // A break the user asked for mid-block ends with focus restarting: say so once.
      // Skip it when they just texted Bodi themselves ("I'm back"): Bodi already answered.
      const justTexted = backFromBreak && (await db().listEvents(s.id, 20)).some((e) => e.type === "sms_received" && nowMs - Date.parse(e.occurred_at) < 3 * 60_000);
      if (backFromBreak && !justTexted) await notify(s.id, "break_over", `Break's over. Back to ${d.task}? Your timer is running again (${d.duration} min).`);
      break;
    }
    case "browser_distraction":
      await maybeDistractionReminder(s, "browser_distraction");
      break;
    case "attention_drift":
      await maybeDistractionReminder(s, type);
      break;
    case "phone_detected":
      await maybeDistractionReminder(s, type);
      break;
    case "break_started": {
      // Transition only if not already on break: guarantees one break reminder per break.
      // A break the user asks for mid-block (text, popup, agent) needs no extra text: they asked for it
      // and the agent already replies. Only a block that ran to its end gets the break reminder.
      const midBlock = s.status === "active" && Date.parse(s.ends_at) - nowMs > 60_000;
      const updated = await set({ status: "break", ends_at: new Date(nowMs + (data.duration as number) * 60_000).toISOString() }, "break");
      if (updated && !midBlock) await notify(s.id, "break", BREAK_TEXT);
      break;
    }
    case "break_ended":
    case "session_completed":
      await set({ status: "completed", ends_at: s.status === "active" ? now : s.ends_at });
      break;
    case "session_stopped":
      await set({ status: "stopped", ends_at: now });
      break;
  }
  return json({ ok: true, eventId });
}

function completedLockIn(session: SessionRow, now: number): Record<string, string> {
  if (session.status !== "active" || Date.parse(session.ends_at) > now || /^(setting up bodi|getting started)$/i.test(session.task)) return {};
  return { lockinStartedAt: new Date(session.started_at).toISOString(), lockinFinishedAt: new Date(session.ends_at).toISOString() };
}

// A timer can outlive the desktop or browser window that started it. When Chrome
// is offline, expire the shared deadline once and leave its existing history event.
export async function finishUnattendedTimer(session: SessionRow): Promise<SessionRow> {
  const now = Date.now();
  if ((session.status !== "active" && session.status !== "break") || Date.parse(session.ends_at) > now) return session;
  const store = db();
  const extension = activeExtension(await store.listConnections(session.id));
  if (extension?.last_seen_at && now - Date.parse(extension.last_seen_at) < HEARTBEAT_TIMEOUT_MS) return session;
  const finished = await store.updateSession(session.id, { status: "completed" }, undefined, session);
  if (!finished) return await store.sessionById(session.id) ?? session;
  await store.insertEvent({
    session_id: session.id,
    event_id: uuidFrom(`unattended_timer:${session.id}:${session.ends_at}`),
    type: session.status === "break" ? "break_ended" : "session_completed",
    occurred_at: session.ends_at,
    data: { source: "web", ...completedLockIn(session, now) },
  });
  return finished;
}
