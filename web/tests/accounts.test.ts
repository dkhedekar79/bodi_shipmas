// Workspaces: no sign-up. Agreeing to the Terms starts a private workspace tied to the browser by a
// cookie. Runs the real route handlers on the in-memory store.
import { describe, it, expect, beforeAll } from "vitest";
import { cleanName, cleanPersonality } from "@/lib/accounts";
import { db } from "@/lib/db";
import { requestMessage } from "@/lib/agent";
import { TRIAGE_INSTRUCTIONS } from "@/lib/chat-triage";

const HOST = "bodi.test";
function req(path: string, method = "GET", body?: unknown, cookie = "", origin = `https://${HOST}`) {
  const headers: Record<string, string> = { host: HOST, "x-forwarded-for": "203.0.113.9" };
  if (cookie) headers.cookie = cookie;
  if (method !== "GET") { headers.origin = origin; headers["content-type"] = "application/json"; }
  return new Request(`https://${HOST}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}
const cookiesOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

describe("names", () => {
  it("are optional and cleaned", () => {
    expect(cleanName("  Sam \n  Lee ")).toBe("Sam Lee");
    expect(cleanName("")).toBeNull();
    expect(cleanName(undefined)).toBeNull();
    expect(() => cleanName("x".repeat(81))).toThrow();
  });
});

describe("personalities", () => {
  it("are one cleaned line, optional, and capped", () => {
    expect(cleanPersonality("  Hype coach.\n Loud,   proud ")).toBe("Hype coach. Loud, proud");
    expect(cleanPersonality("")).toBeNull();
    expect(cleanPersonality(null)).toBeNull();
    expect(() => cleanPersonality("x".repeat(301))).toThrow();
    expect(() => cleanPersonality(42)).toThrow();
  });

  it("reach the agent's request and both prompts say they change tone only", () => {
    expect(JSON.parse(requestMessage("open my notes", { personality: "Strict coach" })).personality).toBe("Strict coach");
    expect(JSON.parse(requestMessage("open my notes", {})).personality).toBeUndefined();
    expect(TRIAGE_INSTRUCTIONS).toMatch(/"personality".*tone only/);
  });
});

describe("workspace flow", () => {
  let start: typeof import("@/app/api/start/route").POST;
  let me: typeof import("@/app/api/me/route");
  let events: typeof import("@/app/api/events/route").POST;
  let history: typeof import("@/app/api/history/route").GET;
  let session: typeof import("@/app/api/session/route").GET;
  beforeAll(async () => {
    delete process.env.SUPABASE_URL;
    start = (await import("@/app/api/start/route")).POST;
    me = await import("@/app/api/me/route");
    events = (await import("@/app/api/events/route")).POST;
    history = (await import("@/app/api/history/route")).GET;
    session = (await import("@/app/api/session/route")).GET;
  });

  it("requires agreeing to the terms", async () => {
    const res = await start(req("/api/start", "POST", { name: "Sam", acceptTerms: false }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("terms_required");
  });

  it("needs no name", async () => {
    const res = await start(req("/api/start", "POST", { acceptTerms: true }));
    expect(res.status).toBe(201);
    expect((await res.json()).user).toMatchObject({ name: "", firstName: "", onboarded: false });
  });

  it("starts a workspace, records focus, shows history, and deletes everything", async () => {
    const res = await start(req("/api/start", "POST", { name: "Sam Lee", acceptTerms: true }));
    expect(res.status).toBe(201);
    const cookie = cookiesOf(res);
    expect(cookie).toMatch(/bodi_auth=bu_/);
    expect(res.headers.getSetCookie().find((c) => c.startsWith("bodi_auth="))).toMatch(/HttpOnly/);
    const { user } = await res.json();

    // Starting again from the same browser keeps the same workspace.
    const again = await start(req("/api/start", "POST", { acceptTerms: true }, cookie));
    expect(again.status).toBe(200);
    expect((await again.json()).user.id).toBe(user.id);

    const who = await (await me.GET(req("/api/me", "GET", undefined, cookie))).json();
    expect(who.user).toMatchObject({ firstName: "Sam", onboarded: false });
    expect(who.user.email).toBeUndefined();

    // Cookie-authenticated writes must come from this site.
    expect((await me.PATCH(req("/api/me", "PATCH", { onboarded: true }, cookie, "https://evil.test"))).status).toBe(403);
    expect((await (await me.PATCH(req("/api/me", "PATCH", { onboarded: true }, cookie))).json()).user.onboarded).toBe(true);

    // A focus block posted from the web app with just the cookie.
    const post = (type: string, data: Record<string, unknown> = {}, ago = 0) => events(req("/api/events", "POST",
      { eventId: crypto.randomUUID(), type, occurredAt: new Date(Date.now() - ago).toISOString(), data }, cookie));
    expect((await post("session_started", { task: "Chemistry", duration: 25 }, 10 * 60_000)).status).toBeLessThan(300);
    expect((await post("session_stopped")).status).toBeLessThan(300);
    // The app's live poll is one /api/me call: it carries the same live session as /api/session.
    const live = await (await me.GET(req("/api/me", "GET", undefined, cookie))).json();
    const sess = await (await session(req("/api/session", "GET", undefined, cookie))).json();

    // Settings → Bodi's personality: saved on the user, shown back, and found from their session for texts.
    expect(live.user.personality).toBe("");
    const set = await (await me.PATCH(req("/api/me", "PATCH", { personality: "  Calm and minimal.  No emoji. " }, cookie))).json();
    expect(set.user.personality).toBe("Calm and minimal. No emoji.");
    expect(await db().personalityForSession(live.session.id)).toBe("Calm and minimal. No emoji.");
    expect((await me.PATCH(req("/api/me", "PATCH", { personality: "x".repeat(301) }, cookie))).status).toBe(400);
    await me.PATCH(req("/api/me", "PATCH", { personality: "" }, cookie));
    expect(await db().personalityForSession(live.session.id)).toBeNull();
    expect(live.user).toMatchObject({ firstName: "Sam", onboarded: true });
    expect({ session: live.session, events: live.events, connections: live.connections }).toEqual(sess);
    expect(live.events.map((e: { type: string }) => e.type)).toEqual(expect.arrayContaining(["session_started", "session_stopped"]));
    const h = await (await history(req("/api/history?tz=0", "GET", undefined, cookie))).json();
    expect(h.blocks).toHaveLength(1);
    expect(h.blocks[0]).toMatchObject({ task: "Chemistry", outcome: "stopped" });

    // Deleting needs an explicit confirmation, then this browser has no workspace.
    expect((await me.DELETE(req("/api/me", "DELETE", {}, cookie))).status).toBe(400);
    const del = await me.DELETE(req("/api/me", "DELETE", { confirm: "delete" }, cookie));
    expect(del.status).toBe(200);
    expect(del.headers.getSetCookie().some((c) => /^bodi_auth=;/.test(c))).toBe(true);
    expect((await me.GET(req("/api/me", "GET", undefined, cookie))).status).toBe(401);
    expect((await history(req("/api/history?tz=0", "GET", undefined, cookie))).status).toBe(401);
  });

  it("stops the current orbit directly even while a paired browser is busy", async () => {
    const cookie = cookiesOf(await start(req("/api/start", "POST", { acceptTerms: true })));
    const post = (type: string, data = {}) => events(req("/api/events", "POST",
      { eventId: crypto.randomUUID(), type, occurredAt: new Date().toISOString(), data }, cookie));
    const live = async () => (await (await me.GET(req("/api/me", "GET", undefined, cookie))).json()).session;
    expect((await post("session_started", { task: "Rewrite", duration: 25 })).status).toBeLessThan(300);
    const { id, startedAt } = await live();
    expect(startedAt).toBeTruthy();
    await db().insertConnection({ session_id: id, device: "extension", last_seen_at: new Date().toISOString(), token_hash: crypto.randomUUID() });
    expect((await post("break_started")).status).toBe(409);
    expect((await post("session_stopped", { startedAt: new Date(0).toISOString() })).status).toBe(409);
    expect((await live()).status).toBe("active");
    expect((await post("session_stopped", { startedAt })).status).toBeLessThan(300);
    expect((await live()).status).toBe("stopped");
  });

  it("refuses a made-up cookie", async () => {
    expect((await me.GET(req("/api/me", "GET", undefined, "bodi_auth=bu_" + "x".repeat(43)))).status).toBe(401);
  });
});
