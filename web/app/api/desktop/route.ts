import { randomUUID } from "node:crypto";
import { activeExtension, feed, HEARTBEAT_TIMEOUT_MS, publicSession } from "@/lib/core";
import { db } from "@/lib/db";
import { authenticateDesktop } from "@/lib/desktop";
import { HttpError, json, rateLimit, readJson, route } from "@/lib/http";
import { validateCommand } from "@/lib/planner";
import { applySessionEvent, finishUnattendedTimer } from "@/lib/session-events";

export const GET = route(async (req) => {
  rateLimit(req, "desktop-state", 180, 60_000);
  const { session, user } = await authenticateDesktop(req);
  const commandId = new URL(req.url).searchParams.get("command");
  const [current, command] = await Promise.all([
    finishUnattendedTimer(session),
    commandId && /^[a-f0-9-]{36}$/i.test(commandId) ? db().getCommand(session.id, commandId) : null,
  ]);
  return json({ session: publicSession(current), workspaceName: user.name, commandStatus: command?.status });
});

export const POST = route(async (req) => {
  rateLimit(req, "desktop-timer", 30, 60_000);
  const auth = await authenticateDesktop(req);
  const { session, user } = auth;
  const body = await readJson(req, 2048);
  if (body.type !== "start_focus" && body.type !== "start_break" && body.type !== "stop_focus") {
    throw new HttpError(400, "unsupported_desktop_action");
  }
  let command;
  try {
    command = validateCommand(body.type, body.payload);
  } catch (error) {
    throw new HttpError(400, "invalid_command", String(error));
  }
  const type = body.type === "start_focus" ? "session_started" : body.type === "start_break" ? "break_started" : "session_stopped";
  const now = new Date();
  const extension = activeExtension(await db().listConnections(session.id));
  if (!extension?.last_seen_at || now.getTime() - Date.parse(extension.last_seen_at) >= HEARTBEAT_TIMEOUT_MS) {
    try {
      await applySessionEvent({ ...auth, role: "web" }, {
        eventId: randomUUID(), type, occurredAt: now.toISOString(), data: command.payload,
      });
      const current = await db().sessionById(session.id);
      if (!current) throw new HttpError(404, "workspace_gone");
      return json({ session: publicSession(current), workspaceName: user.name });
    } catch (error) {
      if (!(error instanceof HttpError && error.code === "extension_paired_use_commands")) throw error;
    }
  }
  const queued = await db().insertCommand({
    session_id: session.id, type: command.type, payload: command.payload,
    source: "web", expires_at: new Date(now.getTime() + 60_000).toISOString(), provider_message_id: null,
  });
  await feed(session.id, "command_queued", { id: queued.id, type: queued.type, source: "desktop" });
  return json({ session: publicSession(session), workspaceName: user.name, commandId: queued.id }, 202);
});

export const DELETE = route(async (req) => {
  const { hash } = await authenticateDesktop(req);
  await db().deleteLogin(hash);
  return json({ unlinked: true });
});
