import { randomBytes, randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import * as desktop from "@/app/api/desktop/route";
import { POST as link } from "@/app/api/desktop/link/route";
import { POST as start } from "@/app/api/start/route";
import { GET as me } from "@/app/api/me/route";
import { POST as events } from "@/app/api/events/route";
import { POST as acknowledge } from "@/app/api/commands/ack/route";
import { sha256 } from "@/lib/auth";
import { db } from "@/lib/db";

const hostname = "desktop.test";
const host = `https://${hostname}`;
function req(path: string, method = "GET", body?: unknown, headers?: HeadersInit) {
  return new Request(host + path, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { host: hostname, origin: host, "Content-Type": "application/json", ...headers },
  });
}
const secret = () => `bd_${randomBytes(32).toString("base64url")}`;
const device = (token: string) => ({ authorization: "Bearer " + token });
const desktopPath = "/api/desktop";
const startFocus = (task: string, duration: number) => ({ type: "start_focus", payload: { task, duration } });
const startEvent = (task: string, duration: number) => ({
  type: "session_started", data: { task, duration }, eventId: randomUUID(), occurredAt: new Date().toISOString(),
});

async function browser() {
  const response = await start(req("/api/start", "POST", { acceptTerms: true }));
  return { cookie: response.headers.getSetCookie().map(line => line.split(";")[0]).join("; ") };
}

it("links the same workspace from its signed-in browser, with a desktop-only credential", async () => {
  const token = secret();
  const challenge = sha256(token);
  const cookie = await browser();

  expect((await desktop.GET(req(desktopPath, "GET", undefined, device(token)))).status).toBe(401);
  expect((await link(req("/api/desktop/link", "POST", { challenge }))).status).toBe(401);
  expect((await link(req("/api/desktop/link", "POST", { challenge }, { ...cookie, origin: "https://other.test" }))).status).toBe(403);
  expect((await link(req("/api/desktop/link", "POST", { challenge }, cookie))).status).toBe(201);
  expect((await desktop.GET(req(desktopPath, "GET", undefined, device(challenge)))).status).toBe(401);
  expect((await me(req("/api/me", "GET", undefined, { cookie: `bodi_auth=${token}` }))).status).toBe(401);
  expect((await events(req("/api/events", "POST", startEvent("unscoped", 2), device(token)))).status).toBe(401);

  const response = await desktop.POST(req(desktopPath, "POST", startFocus("Admissions maths", 37), device(token)));
  expect(response.status).toBe(200);
  const started = (await response.json()).session;
  const dashboard = (await (await me(req("/api/me", "GET", undefined, cookie))).json());
  expect(dashboard.session).toEqual(started);
  expect(started).toMatchObject({ status: "active", task: "Admissions maths", duration: 37 });
  expect(Date.parse(started.endsAt) - Date.parse(started.startedAt)).toBe(37 * 60_000);

  await events(req("/api/events", "POST", startEvent("Dashboard focus", 12), cookie));
  const updated = (await (await desktop.GET(req(desktopPath, "GET", undefined, device(token)))).json()).session;
  expect(updated).toMatchObject({ id: started.id, task: "Dashboard focus", duration: 12 });

  // An unattended block still gets one completion event and stops appearing live.
  await db().updateSession(started.id, { ends_at: new Date(Date.now() - 1000).toISOString() });
  const replies = await Promise.all([
    desktop.GET(req(desktopPath, "GET", undefined, device(token))),
    me(req("/api/me", "GET", undefined, cookie)),
  ]);
  for (const reply of replies) expect((await reply.json()).session.status).toBe("completed");
  expect((await db().listEvents(started.id, 20)).filter(event => event.type === "session_completed")).toHaveLength(1);

  expect((await desktop.DELETE(req(desktopPath, "DELETE", undefined, device(token)))).status).toBe(200);
  expect((await desktop.GET(req(desktopPath, "GET", undefined, device(token)))).status).toBe(401);
  expect((await me(req("/api/me", "GET", undefined, cookie))).status).toBe(200);
});

it("queues for the existing Chrome owner, preserving the phone and Chrome connections", async () => {
  const token = secret();
  const cookie = await browser();
  await link(req("/api/desktop/link", "POST", { challenge: sha256(token) }, cookie));
  const initial = (await (await me(req("/api/me", "GET", undefined, cookie))).json()).session;
  const browserToken = "be_" + randomBytes(32).toString("base64url");
  const connections = await Promise.all([
    db().insertConnection({
      session_id: initial.id, device: "extension", token_hash: sha256(browserToken), last_seen_at: new Date().toISOString(),
    }),
    db().insertConnection({
      session_id: initial.id, device: "phone", verified_at: new Date().toISOString(), consent_at: new Date().toISOString(),
    }),
  ]);

  const response = await desktop.POST(req(desktopPath, "POST", startFocus("Maths", 37), device(token)));
  expect(response.status).toBe(202);
  const { session, commandId } = await response.json();
  expect(session.status).toBe("stopped");
  expect(await db().getCommand(initial.id, commandId)).toMatchObject({ type: "start_focus", status: "pending" });
  expect((await db().listConnections(initial.id)).map(({ id, revoked_at }) => ({ id, revoked_at }))).toEqual(
    connections.map(({ id }) => ({ id, revoked_at: null }))
  );

  await events(req("/api/events", "POST", startEvent("Maths", 37), device(browserToken)));
  await acknowledge(req("/api/commands/ack", "POST", { id: commandId, status: "executed" }, device(browserToken)));
  const synced = await (await desktop.GET(req(desktopPath + "?command=" + commandId, "GET", undefined, device(token)))).json();
  expect(synced.commandStatus).toBe("executed");
  expect(synced.session).toMatchObject({ id: initial.id, status: "active", task: "Maths", duration: 37 });
});
