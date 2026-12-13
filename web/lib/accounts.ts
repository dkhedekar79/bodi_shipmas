import "server-only";
// Bodi accounts: email + password (scrypt), an httpOnly login cookie, and one long-lived "workspace"
// session per user that the extension and phone pair to. Focus blocks are events inside it.
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { newToken, sha256 } from "./auth";
import { db, type SessionRow, type UserRow } from "./db";
import { HttpError } from "./http";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: { N: number; r: number; p: number; maxmem: number }) => Promise<Buffer>;

export const TERMS_VERSION = "2026-12-13";
export const AUTH_COOKIE = "bodi_auth";
/** Not a secret: lets pages show "Dashboard" instead of "Log in" without a request. */
export const SIGNED_IN_COOKIE = "bodi_signed_in";
const LOGIN_DAYS = 30;
const WORKSPACE_DAYS = 120;

// ---------- passwords ----------
const N = 16384, R = 8, P = 1, KEYLEN = 64;
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, KEYLEN, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}
export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, key] = stored.split("$");
  if (alg !== "scrypt" || !salt || !key) return false;
  const want = Buffer.from(key, "base64");
  const got = await scrypt(pw, Buffer.from(salt, "base64"), want.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024 });
  return got.length === want.length && timingSafeEqual(got, want);
}
// Same work whether or not the email exists, so timing doesn't reveal registered emails.
const DUMMY_HASH = "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$" + Buffer.alloc(64).toString("base64");
export const verifyAgainstNothing = (pw: string) => verifyPassword(pw, DUMMY_HASH).then(() => false);

// ---------- validation ----------
export function cleanEmail(v: unknown): string {
  const e = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) throw new HttpError(400, "invalid_email", "Enter a valid email address.");
  return e;
}
export function cleanName(v: unknown): string {
  const n = typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim() : "";
  if (!n || n.length > 80) throw new HttpError(400, "invalid_name", "Enter your name (up to 80 characters).");
  return n;
}
export function checkPassword(v: unknown): string {
  const p = typeof v === "string" ? v : "";
  if (p.length < 8) throw new HttpError(400, "weak_password", "Use at least 8 characters.");
  if (p.length > 200) throw new HttpError(400, "weak_password", "That password is too long.");
  if (/^(.)\1+$/.test(p) || /^(password|12345678|qwertyui)/i.test(p)) throw new HttpError(400, "weak_password", "Pick a less guessable password.");
  return p;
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

/** Start a login: store the token's hash and set both cookies on the response. */
export async function startLogin(res: Response, userId: string) {
  const token = newToken("bw").replace(/^bw_/, "bu_");
  await db().createLogin(sha256(token), userId, new Date(Date.now() + LOGIN_DAYS * 86400_000).toISOString());
  res.headers.append("Set-Cookie", cookie(AUTH_COOKIE, token, LOGIN_DAYS * 86400, true));
  res.headers.append("Set-Cookie", cookie(SIGNED_IN_COOKIE, "1", LOGIN_DAYS * 86400, false));
  return res;
}
export async function endLogin(req: Request, res: Response) {
  const token = readCookie(req, AUTH_COOKIE);
  if (token) await db().deleteLogin(sha256(token)).catch(() => undefined);
  res.headers.append("Set-Cookie", cookie(AUTH_COOKIE, "", 0, true));
  res.headers.append("Set-Cookie", cookie(SIGNED_IN_COOKIE, "", 0, false));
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
  if (!u) throw new HttpError(401, "signed_out", "Please log in.");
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
  return { id: u.id, name: u.name, firstName: u.name.split(" ")[0], email: u.email, onboarded: !!u.onboarded_at, memberSince: u.created_at };
}
