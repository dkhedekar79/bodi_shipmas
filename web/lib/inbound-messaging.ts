import "server-only";
import { after } from "next/server";
import { db, type MessagingChannel } from "@/lib/db";
import { json, route, HttpError } from "@/lib/http";
import { verifyWebhook, webhookFailureReason, parseInbound, linqEventType, parseWhatsAppInbound, replyInChat, showTyping, liveMessaging, whatsappEnabled, messagingNumbers, isLinqDirectChatFor } from "@/lib/messaging";
import { activeExtension, feed, uuidFrom, HEARTBEAT_TIMEOUT_MS } from "@/lib/core";
import { triageText } from "@/lib/chat-triage";
import { buildChatContext } from "@/lib/chat-context";
import { normalizePairingCode, phoneInviteHash } from "@/lib/auth";
import { parseConnectorText, runConnectorText } from "@/lib/connector-text";
import { connectorNames } from "@/lib/connector-types";
import { parseDriveText, runDriveText } from "@/lib/drive-text";
import { trackShipmasUser } from "@/lib/shipmas";

const optOut = /^(stop|stopall|unsubscribe|cancel|end|quit|revoke|optout)$/i;
const ready = /^ready[.!]?$/i;
const unpaired = "Pair your Chrome extension on the Bodi website, then text READY when you want to queue the workspace.";

export const WELCOME = "You’re connected to Bodi. Try “open a Google Doc and start a 25 minute focus timer” or “what tabs are open?” Text STOP to disconnect.";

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
  if (recipient === inbound.address || (recipient && recipient === inbound.phone)) return ignored("own_line");
  if (recipient && recipient !== inbound.recipient) {
    // Linq signs sandbox events for one linked phone and omits the shared line from the payload.
    const sandboxWithoutLine = !isMessages && inbound.recipient === null &&
      process.env.LINQ_WHATSAPP_API_KEY?.startsWith("sk_sbx_");
    const matchesLine = isMessages
      ? await isLinqDirectChatFor(inbound.chatId, recipient, inbound.address)
      : sandboxWithoutLine;
    if (!matchesLine) return ignored("other_line");
  }
  // Every inbound sender (new CONNECT numbers and every text) is counted by Merry Shipmas, after the response so it never blocks.
  const sender = inbound.phone ?? inbound.address;
  const store = db();
  // ...and listed once in phone_users (row count = phone users). Who and when only, never the text.
  const countSender = () => Promise.all([
    trackShipmasUser(sender),
    store.recordPhoneUser(sender, channel).catch((e: unknown) => console.warn("phone_user_record_failed", e instanceof Error ? e.message : String(e))),
  ]);
  try { after(countSender); } catch { void countSender(); } // no request scope (tests): fire and forget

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
      await sendReply(WELCOME);
      await store.insertEvent({
        session_id: linked.session_id, event_id: receivedId, type: "phone_verified", data: { channel }, occurred_at: now,
      });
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
  // "typing…" right away: the answer may need the AI and then Chrome. Kept alive until it's sent.
  if (!optOut.test(text)) {
    const typing = showTyping(channel, inbound.chatId);
    try { after(() => typing); } catch { void typing; } // no request scope (tests)
  }
  const [session, duplicate, events, connections, existing, personality] = await Promise.all([
    store.sessionById(phone.session_id),
    store.hasEvent(phone.session_id, receivedId),
    store.listEvents(phone.session_id, 500),
    store.listConnections(phone.session_id),
    store.smsCommand(phone.session_id, providerMessageId),
    store.personalityForSession(phone.session_id),
  ]);
  if (!session || session.expires_at <= now) {
    await sendReply("This Bodi session has ended. Open Bodi in Chrome and connect your phone again to keep texting me.");
    return ignored("expired");
  }
  sessionId = session.id;
  if (duplicate) return json({ ok: true, duplicate: true });
  // Abuse guard: at most 200 texts per session per day, counted from the event feed.
  const since = Date.now() - 24 * 3600_000;
  const recent = events.filter(e => e.type === "sms_received" && Date.parse(e.occurred_at) >= since).length;
  if (!optOut.test(text) && recent >= 200) {
    await sendReply("You’ve hit today’s limit of texts for this Bodi session. Try again tomorrow, or open Bodi on your laptop.");
    return json({ ok: true, ignored: "daily_limit" });
  }
  if (optOut.test(text)) {
    await store.updateConnection(phone.id, { revoked_at: now });
    await feed(session.id, "phone_disconnected", { reason: "STOP" });
    return json({ ok: true });
  }

  const extension = activeExtension(connections);
  const online = extension?.last_seen_at && Date.now() - Date.parse(extension.last_seen_at) < HEARTBEAT_TIMEOUT_MS;
  const previous = ready.test(text) ? await store.latestSmsPlan(session.id, phone.verified_at) : null;
  const driveIntent = parseDriveText(text);
  const connectorIntent = parseConnectorText(text);
  let response = "";
  let engine = "system";
  if (previous?.status === "draft" && previous.expires_at > now) {
    if (!extension) response = unpaired;
    else if (await store.queueSmsDraft(session.id, previous.id, now, session.expires_at)) {
      await feed(session.id, "command_queued", { id: previous.id, type: previous.type, source: "sms" });
    }
  } else if (existing) {
    // Provider retry after a queue insert. Never run or announce the same work twice.
    response = String(existing.payload.receipt ?? "");
  } else if (connectorIntent) {
    engine = connectorIntent.provider;
    if (connectorIntent.open && !online) {
      response = extension ? "Chrome isn’t checking in. Open it on your laptop, then try again."
        : "Pair Chrome in Bodi Settings to open links on your laptop.";
    } else {
      const result = await runConnectorText(connectorIntent, session.user_id);
      if (result.reply !== undefined) response = result.reply;
      else {
        const command = await store.insertCommand({
          session_id: session.id, type: "open_connector_link", source: "sms", provider_message_id: providerMessageId,
          payload: {
            url: result.url, provider: connectorIntent.provider, connectorConnectionId: result.connectionId, replyConnectionId: phone.id,
            successReply: `Opened the ${connectorNames[connectorIntent.provider]} link in Chrome.`,
          },
          expires_at: new Date(Date.now() + 60_000).toISOString(),
        });
        await feed(session.id, "command_queued", { id: command.id, type: command.type, source: "sms", engine });
      }
    }
  } else if (driveIntent) {
    engine = "google_drive";
    if (driveIntent.action === "open" && !online) {
      response = extension ? "Chrome isn’t checking in. Open it on your laptop, then try again."
        : "Pair Chrome in Bodi Settings to open a Drive file on your laptop.";
    } else {
      const result = await runDriveText(driveIntent, session.user_id);
      if ("reply" in result) response = result.reply;
      else {
        const command = await store.insertCommand({
          session_id: session.id, type: "open_drive_file", source: "sms", provider_message_id: providerMessageId,
          payload: { url: result.file.url, driveConnectionId: result.connectionId, replyConnectionId: phone.id,
            task: result.task, duration: result.duration, successReply: result.duration
              ? `Opened your Drive file in Chrome and started a ${result.duration}-minute focus session.`
              : "Opened your Drive file in Chrome." },
          expires_at: new Date(Date.now() + 60_000).toISOString(),
        });
        await feed(session.id, "command_queued", { id: command.id, type: command.type, source: "sms", engine });
      }
    }
  } else {
    const context = { ...buildChatContext(session, events, !!extension, Date.now(), phone.id), personality };
    const turn = await triageText(text, context);
    engine = turn.engine;
    if (!turn.act) {
      response = turn.reply;
    } else if (!extension) {
      response = "Pair Chrome in Bodi on your laptop so I can do that.";
    } else {
      // Online users get one reply with the actual result. Warn if Chrome has stopped checking in.
      if (!online) response = "Chrome isn’t checking in. Open it within five minutes to run this request.";
      const queue = async (type: string, payload: Record<string, unknown>) => {
        const command = await store.insertCommand({
          session_id: session.id, type, source: "sms",
          payload: { ...payload, replyConnectionId: phone.id, receipt: response, engine },
          expires_at: new Date(Date.now() + 5 * 60_000).toISOString(), provider_message_id: providerMessageId,
        });
        await feed(session.id, "command_queued", { id: command.id, type: command.type, source: "sms", engine });
      };
      const c = turn.control;
      if (!c) {
        await queue("agent_task", { text, ...(turn.actions && { firstActions: turn.actions }) });
      } else {
        const result = { successReply: turn.reply };
        if (c.type === "extend") await queue("start_focus", { ...result, task: session.task, duration: Math.min(90, (context.minutesLeft ?? 0) + c.minutes) });
        else if (c.type === "break") await queue("start_break", { ...result, duration: session.status === "break" ? Math.min(30, (context.minutesLeft ?? 0) + c.minutes) : c.minutes });
        else if (c.type === "resume") await queue("start_focus", { ...result, task: session.task, duration: Math.max(1, Math.min(90, session.duration || 25)), resume: true });
        else await queue("stop_focus", result);
      }
    }
  }

  if (response) await sendReply(response);
  await store.insertEvent({
    session_id: session.id, event_id: receivedId, type: "sms_received",
    data: { length: text.length, ...(!driveIntent && !connectorIntent && { said: text.slice(0, 200), ...(response && { reply: response.slice(0, 200) }) }), connectionId: phone.id, engine }, occurred_at: now,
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
