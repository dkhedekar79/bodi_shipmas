import { db } from "@/lib/db";
import { json, route, HttpError } from "@/lib/http";
import { verifyWebhook, parseInbound, toE164, send, liveMessaging } from "@/lib/messaging";
import { activeExtension, feed, uuidFrom } from "@/lib/core";
import { plan } from "@/lib/ai";


export const POST = route(async (req) => {
  const raw = await req.text();
  if (raw.length > 64_000) throw new HttpError(413, "payload_too_large");
  if (!liveMessaging() || !verifyWebhook(raw, req.headers)) throw new HttpError(401, "invalid_signature");
  let evt: unknown; try { evt = JSON.parse(raw); } catch { throw new HttpError(400, "invalid_json"); }
  const inbound = parseInbound(evt);
  if (!inbound) return json({ ok: true, ignored: true });
  const from = toE164(inbound.from);
  const phone = from ? await db().activePhoneByE164(from) : null;
  if (!phone) return json({ ok: true, ignored: "unverified_sender" }); // never act for unknown senders
  const session = await db().sessionById(phone.session_id);
  if (!session || session.expires_at < new Date().toISOString()) return json({ ok: true, ignored: "expired" });

  // Deduplicate provider message id before acting (durable claim).
  const fresh = await db().insertEvent({ session_id: session.id, event_id: uuidFrom("linq:" + inbound.messageId), type: "sms_received", data: { length: inbound.text.length }, occurred_at: new Date().toISOString() });
  if (!fresh) return json({ ok: true, duplicate: true });

  const text = inbound.text.trim();
  if (/^(stop|unsubscribe|cancel|end|quit)$/i.test(text)) {
    await db().updateConnection(phone.id, { revoked_at: new Date().toISOString() });
    await feed(session.id, "phone_disconnected", { reason: "STOP" });
    await send(from!, "You're opted out of Bodi texts. No more messages will be sent.");
    return json({ ok: true });
  }
  const p = await plan(text, session.task);
  if (!p.ok) { await send(from!, p.clarification); return json({ ok: true }); }
  if (!activeExtension(await db().listConnections(session.id))) {
    await send(from!, "Your laptop isn't paired yet. Open Bodi on your laptop and connect the browser extension first.");
    return json({ ok: true });
  }
  const c = await db().insertCommand({ session_id: session.id, type: p.command.type, payload: p.command.payload, source: "sms",
    expires_at: new Date(Date.now() + 5 * 60_000).toISOString(), provider_message_id: inbound.messageId });
  await feed(session.id, "command_queued", { id: c.id, type: c.type, source: "sms", engine: p.engine });
  await send(from!, p.command.type === "setup_workspace" ? "I've queued your workspace. Confirm on your laptop." : "Queued. Your laptop will apply it shortly.");
  return json({ ok: true });
});
