import { db, type CommandRow } from "@/lib/db";
import { json, route, HttpError } from "@/lib/http";
import { verifyWebhook, parseInbound, toE164, reply, liveMessaging } from "@/lib/messaging";
import { activeExtension, feed, uuidFrom } from "@/lib/core";
import { plan } from "@/lib/ai";
import { validateCommand } from "@/lib/planner";

export const maxDuration = 30;

const optOut = /^(stop|stopall|unsubscribe|cancel|end|quit|revoke|optout)$/i;
const ready = /^ready[.!]?$/i;
const unpaired = "Pair your Chrome extension on the Bodi website, then text READY when you want to queue the workspace.";

function commandReply(command: CommandRow): string {
  if (command.type !== "setup_workspace" && command.type !== "start_focus") return "I’ve queued that request for Chrome.";
  const { task, duration, outline } = command.payload;
  const steps = Array.isArray(outline) ? outline.map((step, index) => `${index + 1}. ${step}`) : [];
  return [`${task} · ${duration} min`, ...steps, "", "Reply READY to queue this in Chrome, or text what you want to change."].join("\n");
}

export const POST = route(async (req) => {
  const raw = await req.text();
  if (Buffer.byteLength(raw) > 64_000) throw new HttpError(413, "payload_too_large");
  if (!liveMessaging() || !verifyWebhook(raw, req.headers)) throw new HttpError(401, "invalid_signature");
  let event: unknown;
  try { event = JSON.parse(raw); } catch { throw new HttpError(400, "invalid_json"); }
  const inbound = parseInbound(event);
  if (!inbound) return json({ ok: true, ignored: true });

  const store = db();
  const from = toE164(inbound.from);
  const phone = from ? await store.activePhoneByE164(from) : null;
  if (!phone?.verified_at) return json({ ok: true, ignored: "unverified_sender" });
  const session = await store.sessionById(phone.session_id);
  const now = new Date().toISOString();
  if (!session || session.expires_at <= now) return json({ ok: true, ignored: "expired" });

  const receivedId = uuidFrom("linq:" + inbound.messageId);
  if (await store.hasEvent(session.id, receivedId)) return json({ ok: true, duplicate: true });
  const text = inbound.text;
  if (optOut.test(text)) {
    await store.updateConnection(phone.id, { revoked_at: now });
    await feed(session.id, "phone_disconnected", { reason: "STOP" });
    return json({ ok: true });
  }

  const previous = await store.latestSmsPlan(session.id, phone.verified_at);
  let response: string;
  if (ready.test(text)) {
    if (!previous || previous.expires_at <= now) {
      response = "Text what you want to revise or work on and I’ll draft a focus block.";
    } else if (previous.status === "executed" || previous.status === "failed") {
      response = "Text what you want to work on next and I’ll draft a new focus block.";
    } else if (!activeExtension(await store.listConnections(session.id))) {
      response = unpaired;
    } else {
      const queued = await store.queueSmsDraft(session.id, previous.id, now, session.expires_at);
      if (queued) await feed(session.id, "command_queued", { id: previous.id, type: previous.type, source: "sms", engine: "nebius" });
      response = "Your workspace is ready in Bodi. Review and confirm it in Chrome when you want to start.";
    }
  } else {
    const existing = await store.smsCommand(session.id, inbound.messageId);
    if (existing) {
      response = commandReply(existing);
    } else {
      const context = previous && previous.expires_at > now ? validateCommand(previous.type, previous.payload) : undefined;
      const proposed = await plan(text, session.task, context);
      if (proposed.simulated) {
        response = "Bodi’s planner is temporarily unavailable. Please try again shortly.";
      } else if (!proposed.ok) {
        response = proposed.clarification;
      } else {
        const { type, payload } = proposed.command;
        const draft = type === "setup_workspace" || type === "start_focus";
        if (draft || activeExtension(await store.listConnections(session.id))) {
          const command = await store.insertCommand({
            session_id: session.id, type, payload, source: "sms", status: draft ? "draft" : "pending",
            expires_at: draft ? session.expires_at : new Date(Date.now() + 5 * 60_000).toISOString(),
            provider_message_id: inbound.messageId,
          });
          if (!draft) await feed(session.id, "command_queued", { id: command.id, type, source: "sms", engine: "nebius" });
          response = commandReply(command);
        } else {
          response = "Pair the Chrome extension on the Bodi website, then send that request again.";
        }
      }
    }
  }

  const result = await reply(inbound.chatId, inbound.eventId, response);
  if (!result.ok) throw new HttpError(502, "reply_failed");
  await store.insertEvent({
    session_id: session.id, event_id: receivedId, type: "sms_received",
    data: { length: text.length }, occurred_at: now,
  });
  return json({ ok: true });
});
