import { newPairingCode, phoneInviteHash } from "@/lib/auth";
import { authenticate } from "@/lib/core";
import { db } from "@/lib/db";
import { HttpError, json, options, rateLimit, readJson, route } from "@/lib/http";
import { messagingNumbers } from "@/lib/messaging";

export const OPTIONS = options;

export const POST = route(async (req) => {
  // A paired extension can invite a phone for its own session.
  const { session } = await authenticate(req);
  rateLimit(req, `phone-invite:${session.id}`, 10, 10 * 60_000);
  const { channel } = await readJson(req);
  if (channel !== undefined && channel !== "messages" && channel !== "whatsapp") throw new HttpError(400, "invalid_channel");
  const channels = messagingNumbers();
  if (channel && !channels[channel]) throw new HttpError(503, "messaging_unavailable", "That messaging channel isn’t available on this deployment.");
  if (!channels.messages && !channels.whatsapp) throw new HttpError(503, "messaging_unavailable", "Messaging setup is unavailable.");
  const store = db();
  const connections = await store.listConnections(session.id);
  if (connections.some(c => c.device === "phone" && c.verified_at && !c.revoked_at)) {
    throw new HttpError(409, "phone_already_connected", "Your phone is already connected.");
  }
  const code = newPairingCode();
  const expiresAt = new Date(Math.min(Date.parse(session.expires_at), Date.now() + 10 * 60_000)).toISOString();
  await store.issuePhoneInvite(session.id, phoneInviteHash(code), expiresAt);
  return json({ code, expiresAt });
});
