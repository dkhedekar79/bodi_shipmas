import { db } from "@/lib/db";
import { json, readJson, route, options, rateLimit, HttpError } from "@/lib/http";
import { authenticate, activeExtension, feed, publicCommand } from "@/lib/core";
import { validateCommand } from "@/lib/planner";

export const OPTIONS = options;

export const GET = route(async (req) => {
  rateLimit(req, "cmdpoll", 600, 60_000);
  const a = await authenticate(req, "extension");
  const ext = a.connection!;
  rateLimit(req, `cmdpoll:${ext.id}`, 60, 60_000);
  const now = new Date().toISOString();
  const [commands] = await Promise.all([
    db().pendingCommands(a.session.id, now),
    (!ext.last_seen_at || Date.now() - Date.parse(ext.last_seen_at) >= 20_000)
      ? db().updateConnection(ext.id, { last_seen_at: now }) : null,
  ]);
  // Don't deliver a phone's pending work after STOP or relinking.
  const linked = commands.some(c => c.source === "sms" && c.payload.replyConnectionId)
    ? (await db().listConnections(a.session.id)).filter(c => c.device === "phone" && c.verified_at && c.consent_at && !c.revoked_at)
    : [];
  const driveConnection = a.session.user_id && commands.some(c => c.type === "open_drive_file")
    ? await db().googleDriveConnection(a.session.user_id).catch(() => null) : null;
  const services = a.session.user_id && commands.some(c => c.type === "open_connector_link")
    ? await db().connectorConnections(a.session.user_id).catch(() => []) : [];
  return json({ commands: commands
    .filter(c => c.type !== "open_drive_file" || (driveConnection !== null && c.payload.driveConnectionId === driveConnection.id))
    .filter(c => c.type !== "open_connector_link" ||
      services.some(service => service.provider === c.payload.provider && service.id === c.payload.connectorConnectionId))
    .filter(c => c.source !== "sms" || !c.payload.replyConnectionId ||
    linked.some(phone => phone.id === c.payload.replyConnectionId)).map(c =>
      publicCommand(c.type === "setup_workspace" ? { ...c, payload: { ...c.payload, urls: [] } } : c)) });
});

export const POST = route(async (req) => {
  rateLimit(req, "cmdpost", 30, 60_000);
  const a = await authenticate(req, "web");
  const body = await readJson(req);
  let cmd;
  try { cmd = validateCommand(body.type, body.payload); } catch (e) { throw new HttpError(400, "invalid_command", String(e)); }
  if (!activeExtension(await db().listConnections(a.session.id))) throw new HttpError(409, "no_paired_extension", "Pair the extension first.");
  const c = await db().insertCommand({ session_id: a.session.id, type: cmd.type, payload: cmd.payload, source: "web", expires_at: new Date(Date.now() + 5 * 60_000).toISOString(), provider_message_id: null });
  await feed(a.session.id, "command_queued", { id: c.id, type: c.type, source: "web" });
  return json({ id: c.id, status: c.status }, 201);
});
