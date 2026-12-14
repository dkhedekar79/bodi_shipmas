import "server-only";
// Bodi workspaces. There is no sign-up or password: someone who agrees to the Terms gets a private
// workspace tied to their browser by a long-lived httpOnly cookie. The workspace owns one long-lived
// session that the extension and phone pair to; focus blocks are events inside it.
import { newToken, sha256 } from "./auth";
import { db, type SessionRow, type UserRow } from "./db";
import { HttpError } from "./http";

export const TERMS_VERSION = "2026-12-13";
export const AUTH_COOKIE = "bodi_auth";
/** Not a secret: lets pages show "Dashboard" instead of "Get started" without a request. */
export const SIGNED_IN_COOKIE = "bodi_signed_in";
// Browsers cap cookies at 400 days; the login slides forward while the workspace is used.
const LOGIN_DAYS = 395;
const WORKSPACE_DAYS = 400;

// ---------- validation ----------
/** An optional display name: empty means "no name". */
export function cleanName(v: unknown): string | null {
  const n = typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim() : "";
  if (n.length > 80) throw new HttpError(400, "invalid_name", "Keep your name under 80 characters.");
  return n || null;
}

export const MAX_PERSONALITY = 300;
/** How the user wants Bodi to sound. One line of plain text; empty means Bodi's default voice. */
export function cleanPersonality(v: unknown): string | null {
  if (v !== null && v !== undefined && typeof v !== "string") throw new HttpError(400, "invalid_personality", "Describe the personality in words.");
  const p = (v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (p.length > MAX_PERSONALITY) throw new HttpError(400, "invalid_personality", `Keep the personality under ${MAX_PERSONALITY} characters.`);
  return p || null;
}

// ---------- cookies ----------
function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.get("cookie") || "";
  for (const part of raw.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}
const secure = () => process.env.NODE_ENV === "production";
function cookie(name: string, value: string, maxAge: number, httpOnly: boolean) {
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; SameSite=Lax${httpOnly ? "; HttpOnly" : ""}${secure() ? "; Secure" : ""}`;
}

/** Tie this browser to a workspace: store the token's hash and set both cookies on the response. */
export async function startLogin(res: Response, userId: string) {
  const token = newToken("bw").replace(/^bw_/, "bu_");
  await db().createLogin(sha256(token), userId, new Date(Date.now() + LOGIN_DAYS * 86400_000).toISOString());
  res.headers.append("Set-Cookie", cookie(AUTH_COOKIE, token, LOGIN_DAYS * 86400, true));
  res.headers.append("Set-Cookie", cookie(SIGNED_IN_COOKIE, "1", LOGIN_DAYS * 86400, false));
  return res;
}
/** Keep a workspace in use from expiring: push the login and its cookies forward about monthly. */
export async function renewLogin(req: Request, res: Response) {
  const token = readCookie(req, AUTH_COOKIE);
  if (!token) return res;
  const days = Number(readCookie(req, "bodi_renewed") || 0);
  const today = Math.floor(Date.now() / 86400_000);
  if (today - days < 30) return res;
  await db().extendLogin(sha256(token), new Date(Date.now() + LOGIN_DAYS * 86400_000).toISOString());
  res.headers.append("Set-Cookie", cookie(AUTH_COOKIE, token, LOGIN_DAYS * 86400, true));
  res.headers.append("Set-Cookie", cookie(SIGNED_IN_COOKIE, "1", LOGIN_DAYS * 86400, false));
  res.headers.append("Set-Cookie", cookie("bodi_renewed", String(today), LOGIN_DAYS * 86400, true));
  return res;
}
export async function endLogin(req: Request, res: Response) {
  const token = readCookie(req, AUTH_COOKIE);
  if (token) await db().deleteLogin(sha256(token)).catch(() => undefined);
  res.headers.append("Set-Cookie", cookie(AUTH_COOKIE, "", 0, true));
  res.headers.append("Set-Cookie", cookie(SIGNED_IN_COOKIE, "", 0, false));
  res.headers.append("Set-Cookie", cookie("bodi_renewed", "", 0, true));
  return res;
}

/** The signed-in user, or null. Cookie-authenticated writes must come from this site. */
export async function userFromRequest(req: Request): Promise<UserRow | null> {
  const token = readCookie(req, AUTH_COOKIE);
  if (!token || !/^bu_[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  if (req.method !== "GET" && req.method !== "HEAD") {
    const origin = req.headers.get("origin");
    const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(",")[0].trim();
    if (!origin || !host || new URL(origin).host !== host) throw new HttpError(403, "cross_site_request");
  }
  return db().userByLogin(sha256(token), new Date().toISOString());
}
export async function requireUser(req: Request): Promise<UserRow> {
  const u = await userFromRequest(req);
  if (!u) throw new HttpError(401, "no_workspace", "Start Bodi first.");
  return u;
}

/** The user's workspace session, created on first use and kept alive while they use Bodi. */
export async function workspace(user: UserRow): Promise<SessionRow> {
  const now = Date.now();
  const keepUntil = new Date(now + WORKSPACE_DAYS * 86400_000).toISOString();
  if (user.current_session_id) {
    const s = await db().sessionById(user.current_session_id);
    if (s && Date.parse(s.expires_at) > now) {
      if (Date.parse(s.expires_at) - now < (WORKSPACE_DAYS - 7) * 86400_000) return (await db().updateSession(s.id, { expires_at: keepUntil })) ?? s;
      return s;
    }
  }
  const iso = new Date(now).toISOString();
  const s = await db().createSession({
    // Web access goes through the login cookie; this token hash only satisfies the column.
    web_token_hash: sha256(newToken("bw")), task: "Getting started", duration: 25, status: "stopped",
    started_at: iso, ends_at: iso, expires_at: keepUntil, pairing_hash: null, pairing_expires_at: null, pairing_used_at: null,
    user_id: user.id,
  });
  await db().updateUser(user.id, { current_session_id: s.id });
  return s;
}

export function publicUser(u: UserRow) {
  return { id: u.id, name: u.name ?? "", firstName: u.name?.split(" ")[0] ?? "", onboarded: !!u.onboarded_at, memberSince: u.created_at, personality: u.personality ?? "" };
}
