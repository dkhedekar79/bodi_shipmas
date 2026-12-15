import { afterEach, expect, it, vi } from "vitest";
import * as challenges from "@/app/api/challenges/route";
import * as me from "@/app/api/me/route";
import { POST as start } from "@/app/api/start/route";
import { POST as event } from "@/app/api/events/route";
import type { RankedChallenge as Challenge } from "@/lib/challenges";

const host = "bodi.test";
function req(path: string, cookie = "", body?: unknown, origin = `https://${host}`) {
  return new Request(`https://${host}/api/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { host, cookie, origin, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function workspace(name: string) {
  const response = await start(req("start", "", { name, acceptTerms: true }));
  expect(response.status).toBe(201);
  return response.headers.getSetCookie()[0].split(";")[0];
}

afterEach(() => vi.useRealTimers());

it("keeps leaderboard requests private and awards points only when a lock-in reaches its deadline", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const [owner, friend, outsider] = await Promise.all(["Sam", "Lee", "Jo"].map(workspace));
  const board = async (cookie: string): Promise<Challenge[]> => (await (await challenges.GET(req("challenges", cookie))).json()).groups;
  const create = { action: "create", name: "Study crew" };
  const post = (type: string, data: Record<string, unknown> = {}) => event(req("events", friend, {
    eventId: crypto.randomUUID(), occurredAt: new Date().toISOString(), type, data,
  }));
  const tick = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60_000);

  expect((await challenges.GET(req("challenges"))).status).toBe(401);
  expect((await challenges.POST(req("challenges", owner, create, "https://other.test"))).status).toBe(403);
  expect((await challenges.POST(req("challenges", owner, { ...create, name: " " }))).status).toBe(400);
  expect((await challenges.POST(req("challenges", owner, create))).status).toBe(201);
  const [group] = await board(owner);
  const code = group.inviteCode.toLowerCase().match(/.{4}/g)!.join("-");
  expect((await challenges.POST(req("challenges", friend, { action: "join", code: "XXXXXXXXXXXX" }))).status).toBe(404);
  expect((await challenges.POST(req("challenges", friend, { action: "join", code }))).status).toBe(200);
  expect(await board(outsider)).toEqual([]);

  expect((await post("session_started", { task: "A private task", duration: 2 })).status).toBe(200);
  expect((await board(owner))[0].members.find(m => m.name === "Lee")).toMatchObject({ focusing: true, lockIns: 0 });
  tick(1);
  await post("break_started", { duration: 5, lockinStartedAt: new Date().toISOString() });
  await post("break_ended");
  expect((await board(owner))[0].members.find(m => m.name === "Lee")).toMatchObject({ focusing: false, lockIns: 0 });

  await post("session_started", { task: "A private task", duration: 1 });
  await post("session_stopped");
  expect((await board(owner))[0].members.find(m => m.name === "Lee")?.lockIns).toBe(0);
  tick(1);
  await post("session_started", { task: "A private task", duration: 1 });
  tick(1);
  await post("break_started");
  await post("break_ended");
  expect((await board(owner))[0].members[0]).toMatchObject({ name: "Lee", focusing: false, lockIns: 1 });

  await post("session_started", { task: "Another private task", duration: 1 });
  tick(1);
  expect((await board(owner))[0].members[0].lockIns).toBe(2);
  expect((await me.GET(req("me", friend))).status).toBe(200);
  const after = await board(owner);
  expect(after[0].members[0]).toMatchObject({ name: "Lee", focusing: false, lockIns: 2 });
  expect(JSON.stringify(after)).not.toContain("private task");
  const lee = after[0].members[0];
  expect(lee.stats.week.sessions).toBeGreaterThan(0);
  expect(lee.stats.week.score).toBeGreaterThan(0);
  expect(lee.stats.joined.components.map(c => c.key)).toEqual(["quality", "volume", "followThrough", "control", "consistency"]);
  expect(after[0].members.find(m => m.name === "Sam")?.stats.week.score).toBe(0);
});
