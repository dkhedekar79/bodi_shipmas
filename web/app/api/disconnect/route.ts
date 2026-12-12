import { db } from "@/lib/db";
import { json, readJson, route, options } from "@/lib/http";
import { authenticate, feed } from "@/lib/core";

export const OPTIONS = options;

// Revoke the extension connection (web or extension may call). Phone uses /api/phone {action:"disable"}.
export const POST = route(async (req) => {
  const a = await authenticate(req);
  await readJson(req);
  await db().revokeExtensions(a.session.id, new Date().toISOString());
  await feed(a.session.id, "extension_disconnected", { by: a.role });
  return json({ ok: true });
});
