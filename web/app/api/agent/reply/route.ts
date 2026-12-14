import { db } from "@/lib/db";
import { json, readJson, route, options, rateLimit, HttpError } from "@/lib/http";
import { authenticate, feed, notify, uuidFrom } from "@/lib/core";
import { isInteractiveEngine } from "@/lib/interactive-providers";
import { MAX_REPLY_CHARS } from "@/lib/agent-tools";

export const OPTIONS = options;

// The extension reports the agent's final reply. It lands in the activity feed and, when the request
// came in by text, goes back to the user's verified phone (or is recorded as a labelled simulation).
export const POST = route(async (req) => {
  rateLimit(req, "agentreply", 30, 60_000);
  const a = await authenticate(req, "extension");
  const body = await readJson(req, 16_000);
  // Keep line breaks (one link per line); squash other runs of spaces.
  const reply = typeof body.reply === "string" ? body.reply.replace(/[^\S\n]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_REPLY_CHARS) : "";
  if (!reply) throw new HttpError(400, "reply_required");
  const goal = typeof body.goal === "string" ? body.goal.slice(0, 300) : undefined;
  const steps = Number.isInteger(body.steps) ? Math.min(Number(body.steps), 50) : undefined;
  const engine = body.engine === "nebius" || isInteractiveEngine(body.engine) ? body.engine : "rules";
  let source = typeof body.source === "string" && /^(popup|web|sms)$/.test(body.source) ? body.source : "popup";
  const commandId = typeof body.commandId === "string" && body.commandId.length <= 64 ? body.commandId : null;
  let replyConnectionId: string | undefined;
  if (commandId) {
    const c = await db().getCommand(a.session.id, commandId);
    if (!c || c.type !== "agent_task") throw new HttpError(404, "command_not_found");
    source = c.source;
    if (typeof c.payload.replyConnectionId === "string") replyConnectionId = c.payload.replyConnectionId;
  }
  if (source === "sms" && (!commandId || !replyConnectionId)) throw new HttpError(400, "missing_phone_command");
  const data = { reply, goal, steps, engine, source, commandId, connectionId: replyConnectionId };
  if (source === "sms" && commandId) {
    const eventId = uuidFrom("agent_reply:" + commandId);
    if (await db().hasEvent(a.session.id, eventId)) return json({ ok: true, duplicate: true });
    const delivery = await notify(a.session.id, "agent_reply", reply, replyConnectionId, commandId);
    if (delivery && !delivery.ok) throw new HttpError(502, "reply_failed");
    await db().insertEvent({ session_id: a.session.id, event_id: eventId, type: "agent_reply", data, occurred_at: new Date().toISOString() });
  } else {
    await feed(a.session.id, "agent_reply", data);
  }
  return json({ ok: true });
});
