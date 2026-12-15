import "server-only";
import { requireUser, workspace } from "@/lib/accounts";
import { bearer, sha256 } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError } from "@/lib/http";

const LOGIN_PREFIX = "desktop:";
const SECRET = /^bd_[A-Za-z0-9_-]{43}$/;

export async function approveDesktop(req: Request, challenge: unknown) {
  const user = await requireUser(req);
  if (typeof challenge !== "string" || !/^[a-f0-9]{64}$/.test(challenge)) {
    throw new HttpError(400, "invalid_desktop_code");
  }
  await db().createLogin(LOGIN_PREFIX + challenge, user.id, new Date(Date.now() + 90 * 86_400_000).toISOString());
}

export async function authenticateDesktop(req: Request) {
  const token = bearer(req);
  if (!token || !SECRET.test(token)) throw new HttpError(401, "desktop_not_linked");
  const hash = LOGIN_PREFIX + sha256(token);
  const user = await db().userByLogin(hash, new Date().toISOString());
  if (!user) throw new HttpError(401, "desktop_not_linked");
  return { hash, user, session: await workspace(user) };
}
