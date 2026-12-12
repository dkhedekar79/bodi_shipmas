import "server-only";
import { after } from "next/server";
import { db, type CommandRow, type MessagingChannel } from "@/lib/db";
import { json, route, HttpError } from "@/lib/http";
import { verifyWebhook, webhookFailureReason, parseInbound, linqEventType, parseWhatsAppInbound, replyInChat, liveMessaging, whatsappEnabled, messagingNumbers, isLinqDirectChatFor } from "@/lib/messaging";
import { activeExtension, feed, uuidFrom } from "@/lib/core";
import { triageText } from "@/lib/chat-triage";
import { buildChatContext } from "@/lib/chat-context";
import { normalizePairingCode, phoneInviteHash } from "@/lib/auth";
import { trackShipmasUser } from "@/lib/shipmas";

const optOut = /^(stop|stopall|unsubscribe|cancel|end|quit|revoke|optout)$/i;
const ready = /^ready[.!]?$/i;
const unpaired = "Pair your Chrome extension on the Bodi website, then text READY when you want to queue the workspace.";

/** Welcome series sent when a phone first connects. */
export const ONBOARDING = [
  "You’re connected to Bodi 🎉 I’m your focus buddy: I live on your laptop (the Chrome extension) and in your texts.",
  "Text me like a friend. Things like:\n• \"set me up for my history essay for 45 min\"\n• \"open a powerpoint\" or \"email my teacher\"\n• \"block youtube\"\n• \"how long left?\" or \"how did I do today?\"\nOr ask me anything, I’ll just answer.",
  "While you focus, Bodi Vision watches on-device (nothing leaves your laptop). I only text you if you’re on your phone or your head’s down for a while. Looking to the side is fine.",
  "Need a pause? Text \"give me 5\" and I’ll pause your timer and camera, then bring both back. \"add 10 min\" extends, \"I’m back\" resumes, \"I’m done\" ends the session. Text STOP any time to disconnect this phone.",
];

function commandReply(command: CommandRow): string {
  if (command.type === "agent_task") return "I’ve sent that to your paired Chrome extension. I’ll text you when it replies.";
  if (command.status !== "draft") return "got it, that's already on its way to your laptop 👍";
  if (command.type !== "setup_workspace" && command.type !== "start_focus") return "I’ve queued that request for Chrome.";
  const { task, duration, outline } = command.payload;
  const steps = Array.isArray(outline) ? outline.map((step, index) => `${index + 1}. ${step}`) : [];
  return [`${task} · ${duration} min`, ...steps, "", "Reply READY to queue this in Chrome, or text what you want to change."].join("\n");
}

export const channelWebhook = (channel: MessagingChannel) => route(async (req) => {
  // Record every hit (result only, no content) so /api/status shows whether the provider reaches us.
  let result = "error";
  try {
    const res = await handleWebhook(channel, req);
    const body = await res.clone().json().catch(() => ({})) as Record<string, unknown>;
    result = body.ignored ? `ignored:${body.ignored === true ? "event" : body.ignored}` : body.error ? String(body.error)
      : body.duplicate ? "duplicate" : body.connected ? "connected" : "ok";
    return res;
  } catch (error) {
    result = error instanceof HttpError ? error.code : "error";
    if (process.env.NODE_ENV !== "production") console.warn("webhook_rejected", result);
    throw error;
  } finally {
    await db().recordWebhook(channel, result).catch(() => undefined);
  }
});

async function handleWebhook(channel: MessagingChannel, req: Request): Promise<Response> {
  const isMessages = channel === "messages";
  const secret = isMessages ? process.env.LINQ_WEBHOOK_SECRET : process.env.LINQ_WHATSAPP_WEBHOOK_SECRET;
  const raw = await req.text();
  if (Buffer.byteLength(raw) > 64_000) throw new HttpError(413, "payload_too_large");
  if (!(isMessages ? liveMessaging() : whatsappEnabled())) throw new HttpError(401, "messaging_off");
  if (!verifyWebhook(raw, req.headers, secret)) {
    throw new HttpError(401, `invalid_signature:${webhookFailureReason(req.headers, secret)}`);
  }
  let event: unknown;
  try { event = JSON.parse(raw); } catch { throw new HttpError(400, "invalid_json"); }
  const deliveryId = req.headers.get("webhook-id")?.replace(/[^\w-]/g, "").slice(0, 80);
  const ignored = (reason: string) => {
    console.info("linq_webhook_ignored", { channel, deliveryId, reason });
    return json({ ok: true, ignored: reason });
  };
  const inbound = isMessages ? parseInbound(event) : parseWhatsAppInbound(event);
  if (!inbound) {
    const type = isMessages ? linqEventType(event) : (event as { type?: string } | null)?.type ?? null;
    if (type === "message.received") return ignored("unsupported_message");
    // Name the event type in /api/status (webhook_hits.result) so unexpected deliveries are diagnosable.
    return ignored(`event:${type ?? "unknown"}`);
  }
  const recipient = messagingNumbers()[channel];
  if (recipient === inbound.address) return ignored("own_line");
  if (recipient && recipient !== inbound.recipient &&
      (!isMessages || !await isLinqDirectChatFor(inbound.chatId, recipient, inbound.address))) return ignored("other_line");
  if (process.env.MS_INGEST_KEY) after(() => trackShipmasUser(inbound.phone ?? inbound.address));

  const store = db();
  const text = inbound.text;
  const providerMessageId = isMessages ? inbound.messageId : `wa:${inbound.messageId}`;
  const receivedId = uuidFrom("linq:" + providerMessageId);
  const now = new Date().toISOString();
  const sendReply = async (response: string) => {
    const result = await replyInChat(channel, inbound.chatId, response, inbound.eventId);
    if (!result.ok) {
      console.warn("linq_reply_failed", { channel, deliveryId, error: result.error });
      throw new HttpError(502, "reply_failed");
    }
  };

  if (/^connect\b/i.test(text)) {
    const code = /^connect\s+([a-z0-9-]+)$/i.exec(text)?.[1];
    const normalized = normalizePairingCode(code);
    if (!recipient) return ignored("line_unconfigured");
    const linked = normalized ? await store.claimPhoneInvite(phoneInviteHash(normalized), inbound) : null;
    if (!linked) {
      await sendReply("That Bodi code couldn’t be used. Open Connect phone in Bodi to get a fresh QR, then send the new CONNECT message.");
      return ignored("invalid_invite");
    }
    if (!(await store.hasEvent(linked.session_id, receivedId))) {
      await sendReply(ONBOARDING[0]);
      await store.insertEvent({
        session_id: linked.session_id, event_id: receivedId, type: "phone_verified", data: { channel }, occurred_at: now,
      });
      // The rest of the welcome, one short text each, in order. Each has its own idempotency key; a failure just stops the series.
      for (const [i, line] of ONBOARDING.slice(1).entries()) {
        const sent = await replyInChat(channel, inbound.chatId, line, `${inbound.eventId ?? receivedId}-welcome-${i + 1}`).catch(() => ({ ok: false }));
        if (!sent.ok) break;
      }
    }
    return json({ ok: true, connected: true });
  }

  let sessionId: string | null = null;
  try {
  const phone = await store.activePhoneByAddress(channel, inbound.address) ??
    (isMessages && inbound.phone ? await store.activePhoneByE164(inbound.phone) : null);
  if (!phone?.verified_at) {
    // Never leave an unknown sender on "Delivered": tell them how to link this phone.
    await sendReply("Hi, I’m Bodi! This phone isn’t linked to a Bodi session yet. Open Bodi on your laptop, choose Connect phone, and send me the CONNECT message it shows.");
    return ignored("unverified_sender");
  }
  const session = await store.sessionById(phone.session_id);
  if (!session || session.expires_at <= now) {
    await sendReply("This Bodi session has ended. Open Bodi in Chrome and connect your phone again to keep texting me.");
    return ignored("expired");
  }
  sessionId = session.id;
  if (await store.hasEvent(session.id, receivedId)) return json({ ok: true, duplicate: true });
  // Abuse guard: at most 200 texts per session per day, counted from the event feed.
  const since = Date.now() - 24 * 3600_000;
  const recent = (await store.listEvents(session.id, 500)).filter(e => e.type === "sms_received" && Date.parse(e.occurred_at) >= since).length;
  if (!optOut.test(text) && recent >= 200) {
    await sendReply("You’ve hit today’s limit of texts for this Bodi session. Try again tomorrow, or open Bodi on your laptop.");
    return json({ ok: true, ignored: "daily_limit" });
  }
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
      if (queued) await feed(session.id, "command_queued", { id: previous.id, type: previous.type, source: "sms" });
      response = "Your workspace is queued. Bodi will open it when your paired Chrome extension receives it.";
    }
  } else {
    const existing = await store.smsCommand(session.id, providerMessageId);
    if (existing) {
      response = commandReply(existing);
    } else {
      // Talk like a friend who knows how the session is going; only send work to the laptop when the text asks for it.
      const paired = !!activeExtension(await store.listConnections(session.id));
      const context = buildChatContext(session, await store.listEvents(session.id, 300), paired);
      const triage = await triageText(text, context);
      const queue = async (type: string, payload: Record<string, unknown>) => {
        const command = await store.insertCommand({
          session_id: session.id, type, payload, source: "sms",
          expires_at: new Date(Date.now() + 5 * 60_000).toISOString(), provider_message_id: providerMessageId,
        });
        await feed(session.id, "command_queued", { id: command.id, type: command.type, source: "sms", engine: type === "agent_task" ? "agent" : triage.engine });
        return command;
      };
      if (!triage.act) {
        response = triage.reply;
      } else if (!paired) {
        response = `${triage.reply} …actually your laptop isn't paired yet. Open Bodi on it and connect the Chrome extension, then text me again.`;
      } else if (triage.control) {
        const c = triage.control;
        if (c.type === "extend") await queue("start_focus", { task: session.task, duration: Math.min(90, (context.minutesLeft ?? 0) + c.minutes) });
        else if (c.type === "break") await queue("start_break", { duration: session.status === "break" ? Math.min(30, (context.minutesLeft ?? 0) + c.minutes) : c.minutes });
        else if (c.type === "resume") await queue("start_focus", { task: session.task, duration: Math.max(1, Math.min(90, session.duration || 25)), resume: true });
        else await queue("stop_focus", {});
        response = triage.reply;
      } else {
        const command = await queue("agent_task", { text, replyConnectionId: phone.id });
        response = triage.reply || commandReply(command);
      }
    }
  }

  await sendReply(response);
  await store.insertEvent({
    session_id: session.id, event_id: receivedId, type: "sms_received",
    // Keep a short copy of the exchange so Bodi remembers the conversation and doesn't repeat itself.
    data: { length: text.length, said: text.slice(0, 200), reply: response.slice(0, 200) }, occurred_at: now,
  });
  return json({ ok: true });
  } catch (error) {
    // Never leave a text on "Delivered": tell the sender, and record why in the session feed.
    const message = error instanceof Error ? error.message.slice(0, 200) : "unknown";
    console.error("inbound_message_failed", message);
    // A failed reply is retried by the provider with the same idempotency key.
    if (error instanceof HttpError && error.code === "reply_failed") throw error;
    await replyInChat(channel, inbound.chatId, "Sorry, something went wrong on my side and I couldn’t do that. Try again in a minute.").catch(() => undefined);
    if (sessionId) await feed(sessionId, "sms_error", { error: message }).catch(() => undefined);
    return json({ ok: false, error: "inbound_failed" });
  }
}
