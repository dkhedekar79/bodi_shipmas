import { db } from "@/lib/db";
import { json, readJson, route, rateLimit, HttpError } from "@/lib/http";
import { cleanName, endLogin, publicUser, renewLogin, requireUser, workspace } from "@/lib/accounts";
import { connectionState, publicEvent, publicSession } from "@/lib/core";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  const s = await workspace(user);
  const [conns, events] = await Promise.all([db().listConnections(s.id), db().listEvents(s.id, 200)]);
  // Also the live feed /api/session returns, so the app needs one request per poll, not two in a row.
  const feed = events.slice(0, 50).filter((e) => e.type !== "heartbeat").map(publicEvent);
  return renewLogin(req, json({ user: publicUser(user), session: publicSession(s), events: feed, connections: connectionState(conns, events) }));
});

export const PATCH = route(async (req) => {
  const user = await requireUser(req);
  const body = await readJson(req);
  const patch: { name?: string | null; onboarded_at?: string } = {};
  if (body.name !== undefined) patch.name = cleanName(body.name);
  if (body.onboarded === true && !user.onboarded_at) patch.onboarded_at = new Date().toISOString();
  if (Object.keys(patch).length) await db().updateUser(user.id, patch);
  return json({ user: publicUser({ ...user, ...patch }) });
});

// Delete this workspace and everything stored with it, then forget this browser.
export const DELETE = route(async (req) => {
  rateLimit(req, "delete-workspace", 5, 60 * 60_000);
  const user = await requireUser(req);
  const body = await readJson(req);
  if (body.confirm !== "delete") throw new HttpError(400, "confirm_required", "Confirm to delete your data.");
  await db().deleteUser(user.id);
  return endLogin(req, json({ ok: true }));
});
