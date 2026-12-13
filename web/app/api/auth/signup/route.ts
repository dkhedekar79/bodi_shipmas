import { db } from "@/lib/db";
import { json, readJson, route, rateLimit, HttpError } from "@/lib/http";
import { checkPassword, cleanEmail, cleanName, hashPassword, publicUser, startLogin, TERMS_VERSION, workspace } from "@/lib/accounts";

export const POST = route(async (req) => {
  rateLimit(req, "signup", 10, 60 * 60_000);
  const body = await readJson(req);
  const name = cleanName(body.name);
  const email = cleanEmail(body.email);
  const password = checkPassword(body.password);
  if (body.acceptTerms !== true) throw new HttpError(400, "terms_required", "Please agree to the Terms and Privacy Policy to continue.");
  const user = await db().createUser({
    name, email, password_hash: await hashPassword(password),
    terms_version: TERMS_VERSION, terms_accepted_at: new Date().toISOString(),
  });
  if (!user) throw new HttpError(409, "email_taken", "There's already an account with that email. Log in instead?");
  await workspace(user);
  return startLogin(json({ user: publicUser(user) }, 201), user.id);
});
