// Accounts: password hashing, validation, and the signup → session → history → delete flow
// through the real route handlers on the in-memory store.
import { describe, it, expect, beforeAll } from "vitest";
import { checkPassword, cleanEmail, cleanName, hashPassword, verifyPassword } from "@/lib/accounts";

const HOST = "bodi.test";
function req(path: string, method = "GET", body?: unknown, cookie = "", origin = `https://${HOST}`) {
  const headers: Record<string, string> = { host: HOST, "x-forwarded-for": "203.0.113.9" };
  if (cookie) headers.cookie = cookie;
  if (method !== "GET") { headers.origin = origin; headers["content-type"] = "application/json"; }
  return new Request(`https://${HOST}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}
const cookiesOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

describe("passwords and validation", () => {
  it("hashes with a salt and verifies", async () => {
    const a = await hashPassword("correct horse"), b = await hashPassword("correct horse");
    expect(a).not.toBe(b);
    expect(a.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("correct horse", a)).toBe(true);
    expect(await verifyPassword("wrong horse", a)).toBe(false);
    expect(await verifyPassword("x", "garbage")).toBe(false);
  });
  it("cleans emails and names, and rejects weak passwords", () => {
    expect(cleanEmail("  Sam@Example.COM ")).toBe("sam@example.com");
    expect(() => cleanEmail("not-an-email")).toThrow();
    expect(cleanName("  Sam \n  Lee ")).toBe("Sam Lee");
    expect(() => cleanName("")).toThrow();
    expect(() => checkPassword("short")).toThrow();
    expect(() => checkPassword("aaaaaaaaaa")).toThrow();
    expect(checkPassword("a-good-passphrase")).toBe("a-good-passphrase");
  });
});

describe("account flow", () => {
  let signup: typeof import("@/app/api/auth/signup/route").POST;
  let login: typeof import("@/app/api/auth/login/route").POST;
  let logout: typeof import("@/app/api/auth/logout/route").POST;
  let me: typeof import("@/app/api/me/route");
  let events: typeof import("@/app/api/events/route").POST;
  let history: typeof import("@/app/api/history/route").GET;
  beforeAll(async () => {
    delete process.env.SUPABASE_URL;
    signup = (await import("@/app/api/auth/signup/route")).POST;
    login = (await import("@/app/api/auth/login/route")).POST;
    logout = (await import("@/app/api/auth/logout/route")).POST;
    me = await import("@/app/api/me/route");
    events = (await import("@/app/api/events/route")).POST;
    history = (await import("@/app/api/history/route")).GET;
  });
  const user = { name: "Sam Lee", email: "sam@example.com", password: "revision-rocks-1", acceptTerms: true };

  it("requires accepting the terms", async () => {
    const res = await signup(req("/api/auth/signup", "POST", { ...user, acceptTerms: false }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("terms_required");
  });

  it("signs up, records focus, shows history, and deletes everything", async () => {
    const res = await signup(req("/api/auth/signup", "POST", user));
    expect(res.status).toBe(201);
    const cookie = cookiesOf(res);
    expect(cookie).toMatch(/bodi_auth=bu_/);
    expect(res.headers.getSetCookie().find((c) => c.startsWith("bodi_auth="))).toMatch(/HttpOnly/);

    // Same email again is refused, in any case.
    expect((await signup(req("/api/auth/signup", "POST", { ...user, email: "SAM@example.com" }))).status).toBe(409);

    const who = await (await me.GET(req("/api/me", "GET", undefined, cookie))).json();
    expect(who.user).toMatchObject({ firstName: "Sam", email: "sam@example.com", onboarded: false });

    // Cookie-authenticated writes must come from this site.
    expect((await me.PATCH(req("/api/me", "PATCH", { onboarded: true }, cookie, "https://evil.test"))).status).toBe(403);
    expect((await (await me.PATCH(req("/api/me", "PATCH", { onboarded: true }, cookie))).json()).user.onboarded).toBe(true);

    // A focus block posted from the web app with just the login cookie.
    const post = (type: string, data: Record<string, unknown> = {}, ago = 0) => events(req("/api/events", "POST",
      { eventId: crypto.randomUUID(), type, occurredAt: new Date(Date.now() - ago).toISOString(), data }, cookie));
    expect((await post("session_started", { task: "Chemistry", duration: 25 }, 10 * 60_000)).status).toBeLessThan(300);
    expect((await post("session_stopped")).status).toBeLessThan(300);
    const h = await (await history(req("/api/history?tz=0", "GET", undefined, cookie))).json();
    expect(h.blocks).toHaveLength(1);
    expect(h.blocks[0]).toMatchObject({ task: "Chemistry", outcome: "stopped" });
    expect(h.stats.weekBlocks).toBe(1);

    // Log out, wrong password, log back in.
    await logout(req("/api/auth/logout", "POST", {}, cookie));
    expect((await me.GET(req("/api/me", "GET", undefined, cookie))).status).toBe(401);
    expect((await login(req("/api/auth/login", "POST", { email: user.email, password: "nope-nope-nope" }))).status).toBe(401);
    const back = await login(req("/api/auth/login", "POST", { email: user.email, password: user.password }));
    expect(back.status).toBe(200);
    const cookie2 = cookiesOf(back);

    // Deleting needs the password, then removes the account.
    expect((await me.DELETE(req("/api/me", "DELETE", { password: "wrong-wrong" }, cookie2))).status).toBe(401);
    expect((await me.DELETE(req("/api/me", "DELETE", { password: user.password }, cookie2))).status).toBe(200);
    expect((await me.GET(req("/api/me", "GET", undefined, cookie2))).status).toBe(401);
    expect((await login(req("/api/auth/login", "POST", { email: user.email, password: user.password }))).status).toBe(401);
  });
});
