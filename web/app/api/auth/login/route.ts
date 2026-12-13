import { db } from "@/lib/db";
import { json, readJson, route, rateLimit, HttpError } from "@/lib/http";
import { cleanEmail, publicUser, startLogin, verifyAgainstNothing, verifyPassword } from "@/lib/accounts";

export const POST = route(async (req) => {
  rateLimit(req, "login", 12, 10 * 60_000);
  const body = await readJson(req);
  const email = cleanEmail(body.email);
  const password = typeof body.password === "string" ? body.password.slice(0, 200) : "";
  rateLimit(req, `login:${email}`, 8, 10 * 60_000);
  const user = await db().userByEmail(email);
  const ok = user ? await verifyPassword(password, user.password_hash) : await verifyAgainstNothing(password);
  if (!user || !ok) throw new HttpError(401, "bad_login", "That email and password don't match.");
  return startLogin(json({ user: publicUser(user) }), user.id);
});
