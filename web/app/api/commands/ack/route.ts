import { db } from "@/lib/db";
import { json, readJson, route, options, HttpError } from "@/lib/http";
import { authenticate, feed, notify } from "@/lib/core";

export const OPTIONS = options;

export const POST = route(async (req) => {
  const a = await authenticate(req, "extension");
  const body = await readJson(req);
  const id = typeof body.id === "string" ? body.id : "";
  const status = body.status;
  if (!id || id.length > 64 || (status !== "executed" && status !== "failed")) throw new HttpError(400, "invalid_ack");
  const error = typeof body.error === "string" ? body.error.slice(0, 200) : null;
  const now = new Date().toISOString();
  const updated = await db().ackCommand(a.session.id, id, status, status === "failed" ? error : null, now);
  if (!updated) {
    const existing = await db().getCommand(a.session.id, id);
    if (!existing) throw new HttpError(404, "command_not_found");
    if (existing.status === status) return json({ ok: true }); // idempotent retry
    throw new HttpError(409, "already_acked");
  }
  await feed(a.session.id, "command_acked", { id, type: updated.type, status, error: status === "failed" ? error : undefined });
  // Agent tasks text their own reply via /api/agent/reply; only a failure needs a note here.
  if (updated.source === "sms" && !(updated.type === "agent_task" && status === "executed")) {
    const task = (updated.payload as { task?: string }).task;
    const { successReply, replyConnectionId } = updated.payload;
    const message = status === "executed"
      ? (typeof successReply === "string" && successReply ? successReply : updated.type === "setup_workspace" ? `Workspace ready for ${task}. Timer running. Lock in!` : "Done on your laptop.")
      : "Your laptop couldn't complete that. Check the Bodi extension.";
    await notify(a.session.id, "command_result", message, typeof replyConnectionId === "string" ? replyConnectionId : undefined, updated.id);
  }
  return json({ ok: true });
});
