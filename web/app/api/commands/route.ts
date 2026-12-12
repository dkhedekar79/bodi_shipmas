import { db } from "@/lib/db";
import { json, readJson, route, options, rateLimit, HttpError } from "@/lib/http";
import { authenticate, activeExtension, feed, publicCommand } from "@/lib/core";
import { validateCommand } from "@/lib/planner";

export const OPTIONS = options;

export const GET = route(async (req) => {
  rateLimit(req, "cmdpoll", 60, 60_000);
  const a = await authenticate(req, "extension");
  await db().updateConnection(a.connection!.id, { last_seen_at: new Date().toISOString() });
  const cmds = await db().pendingCommands(a.session.id, new Date().toISOString());
  return json({ commands: cmds.map(publicCommand) });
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
