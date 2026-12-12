import { newToken, sha256, newPairingCode, pairingHash } from "@/lib/auth";
import { db } from "@/lib/db";
import { json, readJson, route, options, rateLimit, HttpError } from "@/lib/http";
import { authenticate, publicSession, connectionState, publicEvent, feed } from "@/lib/core";

export const OPTIONS = options;

export const POST = route(async (req) => {
  rateLimit(req, "session", 20, 60 * 60_000);
  const body = await readJson(req);
  const task = typeof body.task === "string" ? body.task.replace(/\s+/g, " ").trim() : "";
  const duration = Number(body.duration);
  if (!task || task.length > 200) throw new HttpError(400, "invalid_task", "Task is required (max 200 characters).");
  if (!Number.isInteger(duration) || duration < 1 || duration > 90) throw new HttpError(400, "invalid_duration", "Duration must be 1-90 minutes.");
  const now = new Date();
  const token = newToken("bw");
  const pairingCode = newPairingCode();
  const pairingExpiresAt = new Date(now.getTime() + 5 * 60_000).toISOString();
  const s = await db().createSession({
    web_token_hash: sha256(token), task, duration, status: "active",
    started_at: now.toISOString(), ends_at: new Date(now.getTime() + duration * 60_000).toISOString(),
    expires_at: new Date(now.getTime() + 24 * 3600_000).toISOString(),
    pairing_hash: pairingHash(pairingCode), pairing_expires_at: pairingExpiresAt, pairing_used_at: null,
  });
  await feed(s.id, "session_started", { task, duration, source: "web" });
  return json({ sessionId: s.id, token, session: publicSession(s), pairingCode, pairingExpiresAt }, 201);
});

export const GET = route(async (req) => {
  const a = await authenticate(req);
  const [events, conns] = await Promise.all([db().listEvents(a.session.id, 50), db().listConnections(a.session.id)]);
  return json({
    session: publicSession(a.session),
    events: events.filter((e) => e.type !== "heartbeat").map(publicEvent),
    connections: connectionState(conns, events),
  });
});
