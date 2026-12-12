import { sha256, sixDigitCode, safeEqual } from "@/lib/auth";
import { db } from "@/lib/db";
import { json, readJson, route, options, rateLimit, HttpError } from "@/lib/http";
import { authenticate, feed } from "@/lib/core";
import { liveMessaging, send, toE164 } from "@/lib/messaging";

export const OPTIONS = options;

// actions: start {phone, consent:true} -> sends code; verify {code}; disable.
export const POST = route(async (req) => {
  rateLimit(req, "phone", 10, 10 * 60_000);
  const a = await authenticate(req, "web");
  const body = await readJson(req);
  const now = new Date().toISOString();
  const conns = await db().listConnections(a.session.id);
  const phone = conns.find((c) => c.device === "phone" && !c.revoked_at);

  if (body.action === "disable") {
    await db().clearPhoneInvite(a.session.id);
    if (phone) await db().updateConnection(phone.id, { revoked_at: now, verify_code_hash: null });
    await feed(a.session.id, "phone_disconnected", {});
    return json({ ok: true, phoneVerified: false });
  }
  if (!liveMessaging()) throw new HttpError(503, "phone_unavailable", "Live texting is not enabled on this deployment. Use the simulated chat.");

  if (body.action === "start") {
    if (body.consent !== true) throw new HttpError(400, "consent_required");
    const e164 = toE164(body.phone);
    if (!e164) throw new HttpError(400, "invalid_phone");
    const allow = (process.env.PREVERIFIED_PHONES || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (allow.length && !allow.includes(e164)) throw new HttpError(403, "phone_not_allowlisted", "Live texting is limited to the team's demo phone.");
    if (phone) await db().updateConnection(phone.id, { revoked_at: now });
    const code = sixDigitCode();
    const c = await db().insertConnection({ session_id: a.session.id, device: "phone", phone_e164: e164, consent_at: now,
      verify_code_hash: sha256(`otp:${a.session.id}:${code}`), verify_expires_at: new Date(Date.now() + 10 * 60_000).toISOString() });
    const r = await send(e164, `Your Bodi code is ${code}. Reply STOP to opt out.`);
    if (!r.ok) { await db().updateConnection(c.id, { revoked_at: now }); throw new HttpError(502, "send_failed", r.error); }
    return json({ ok: true, codeSent: true });
  }
  if (body.action === "verify") {
    if (!phone || !phone.verify_code_hash || !phone.verify_expires_at || phone.verify_expires_at < now) throw new HttpError(400, "no_pending_verification");
    if (phone.verify_attempts >= 5) throw new HttpError(429, "too_many_attempts");
    const code = typeof body.code === "string" ? body.code.trim() : "";
    await db().updateConnection(phone.id, { verify_attempts: phone.verify_attempts + 1 });
    if (!/^\d{6}$/.test(code) || !safeEqual(sha256(`otp:${a.session.id}:${code}`), phone.verify_code_hash)) throw new HttpError(400, "wrong_code");
    await db().revokePhoneElsewhere(phone.phone_e164!, phone.id, now); // one active verified session per phone
    await db().updateConnection(phone.id, { verified_at: now, verify_code_hash: null });
    await feed(a.session.id, "phone_verified", {});
    return json({ ok: true, phoneVerified: true });
  }
  throw new HttpError(400, "invalid_action");
});
