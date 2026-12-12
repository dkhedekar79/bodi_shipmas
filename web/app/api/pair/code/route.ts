import { newPairingCode, pairingHash } from "@/lib/auth";
import { db } from "@/lib/db";
import { json, route, options, rateLimit } from "@/lib/http";
import { authenticate } from "@/lib/core";

export const OPTIONS = options;

export const POST = route(async (req) => {
  rateLimit(req, "paircode", 30, 10 * 60_000);
  const a = await authenticate(req, "web");
  const pairingCode = newPairingCode();
  const pairingExpiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
  await db().rotatePairing(a.session.id, pairingHash(pairingCode), pairingExpiresAt);
  return json({ pairingCode, pairingExpiresAt });
});
