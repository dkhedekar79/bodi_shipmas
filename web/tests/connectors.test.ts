import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/integrations/services/route";
import { GET as callback } from "@/app/api/integrations/services/callback/[provider]/route";
import { startLogin } from "@/lib/accounts";
import { lookupConnector } from "@/lib/connector-content";
import { completeConnectorOAuth, connectorConfig } from "@/lib/connector-oauth";
import { parseConnectorText, runConnectorText } from "@/lib/connector-text";
import type { Connector } from "@/lib/connector-types";
import { db } from "@/lib/db";

const origin = "http://localhost:3000";
const endpoint = origin + "/api/integrations/services";

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("SUPABASE_URL", "");
  vi.stubEnv("BODI_CONNECTOR_ORIGIN", origin);
  vi.stubEnv("BODI_CONNECTOR_TOKEN_KEY", "f1".repeat(32));
  for (const prefix of ["GOOGLE_CLASSROOM", "GOOGLE_MEET", "SLACK", "DISCORD"]) {
    vi.stubEnv(`${prefix}_CLIENT_ID`, prefix);
    vi.stubEnv(`${prefix}_CLIENT_SECRET`, "fixture-secret");
  }
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

async function login() {
  const user = await db().createUser({ name: null, terms_version: "test", terms_accepted_at: new Date().toISOString() });
  const response = await startLogin(new Response(), user.id);
  const cookie = response.headers.getSetCookie()[0].split(";")[0];
  async function post(provider: string, action: string, query?: string) {
    return POST(new Request(endpoint, { method: "POST", headers: { host: "localhost:3000", origin, cookie },
      body: JSON.stringify({ provider, action, query }) }));
  }
  return { user, cookie, post };
}

function mockProviders() {
  return vi.fn(async (input: string | URL, opts?: RequestInit) => {
    const url = new URL(input);
    const params = new URLSearchParams(String(opts?.body));
    const credentials = (provider: Connector) => ({
      access_token: `${provider}-access`, refresh_token: `${provider}-refresh`,
      scope: connectorConfig(provider)!.scopes.join(provider === "slack" ? "," : " ")
        .replace("classroom.coursework.me.readonly", "classroom.student-submissions.me.readonly"),
      expires_in: 3600,
    });
    if (url.href === "https://oauth2.googleapis.com/token") {
      return Response.json(credentials(params.get("client_id") === "GOOGLE_MEET" ? "meet" : "classroom"));
    }
    if (url.href === "https://slack.com/api/oauth.v2.access") {
      return Response.json({ ok: true, team: { id: "TBODI" }, authed_user: credentials("slack") });
    }
    if (url.href === "https://discord.com/api/oauth2/token") return Response.json(credentials("discord"));
    if (url.href === "https://discord.com/api/oauth2/token/revoke") return new Response(null, { status: 200 });

    const auth = new Headers(opts?.headers).get("authorization");
    if (url.hostname === "classroom.googleapis.com") {
      expect(auth).toBe("Bearer classroom-access");
      if (url.pathname.endsWith("/courses")) return Response.json({ courses: [{ name: "Biology", id: "123" }] });
      const due = new Date(Date.now() + 2 * 86_400_000);
      return Response.json({ courseWork: [{
        title: "Cell diagram", alternateLink: "https://classroom.google.com/c/123/a/456/details",
        dueDate: { year: due.getUTCFullYear(), month: due.getUTCMonth() + 1, day: due.getUTCDate() },
      }] });
    }
    if (url.hostname === "www.googleapis.com") {
      expect(auth).toBe("Bearer meet-access");
      expect(url.pathname).toContain("/calendars/primary/events");
      return Response.json({ items: [
        { summary: "Study together", hangoutLink: "https://meet.google.com/abc-defg-hij" },
        { summary: "Untrusted link", hangoutLink: "https://example.org/" },
      ] });
    }
    if (url.hostname === "slack.com") {
      expect(auth).toBe("Bearer slack-access");
      if (url.pathname.endsWith("users.conversations")) {
        expect(url.searchParams.get("types")).toBe("public_channel");
        return Response.json({ ok: true, channels: [{ id: "CDESIGN", name: "design" }, { id: "CPRIVATE", name: "private", is_private: true }] });
      }
      if (url.pathname.endsWith("conversations.history")) {
        expect(url.searchParams.get("channel")).toBe("CDESIGN");
        expect(url.searchParams.get("limit")).toBe("15");
        return Response.json({ ok: true, messages: [{ type: "message", ts: "1234.567890", text: "Checklist private body" }] });
      }
      if (url.pathname.endsWith("chat.getPermalink")) {
        expect(url.searchParams.get("channel")).toBe("CDESIGN");
        return Response.json({ ok: true, permalink: "https://bodi.slack.com/archives/CDESIGN/p1234567890" });
      }
    }
    if (url.href === "https://discord.com/api/v10/users/@me/guilds?limit=200") {
      expect(auth).toBe("Bearer discord-access");
      return Response.json([{ name: "Shipmas", id: "123456789012345678" }]);
    }
    throw new Error("Unexpected provider request");
  });
}

describe("work and study connections", () => {
  it("validates OAuth state, exposes only connection status and deletes credentials on disconnect", async () => {
    const fetch = mockProviders();
    vi.stubGlobal("fetch", fetch);
    const { cookie, post, user } = await login();
    const other = await login();
    const start = await post("discord", "connect");
    expect(start.status).toBe(200);
    const oauth = new URL((await start.json()).url);
    expect(oauth.searchParams.get("scope")).toBe("guilds");
    const stateCookie = start.headers.getSetCookie()[0].split(";")[0];
    const discordCallback = (auth: string) => callback(new NextRequest(
      `${endpoint}/callback/discord?state=${oauth.searchParams.get("state")}&code=fixture`,
      { headers: { cookie: `${auth}; ${stateCookie}` } }), { params: Promise.resolve({ provider: "discord" }) });
    expect((await discordCallback(other.cookie)).headers.get("location")).toContain("result=invalid");
    expect(fetch).not.toHaveBeenCalled();
    expect((await discordCallback(cookie)).headers.get("location")).toContain("result=connected");
    expect((await db().connectorConnections(user.id))[0].encrypted_token).not.toContain("discord-refresh");
    const status = await GET(new Request(endpoint, { headers: { cookie } }));
    expect(await status.json()).toEqual({ connected: ["discord"], enabled: ["classroom", "meet", "slack", "discord"] });
    expect((await other.post("discord", "lookup")).status).toBe(409);
    expect(await (await post("discord", "lookup")).json()).toMatchObject({ items: [{ title: "Shipmas" }] });
    expect(await (await post("discord", "disconnect")).json()).toEqual({ revoked: true });
    expect(await db().connectorConnections(user.id)).toEqual([]);
    expect((await post("gmail", "connect")).status).toBe(400);
  });

  it("returns Classroom, Meet, Slack and Discord links without returning Slack message text", async () => {
    vi.stubGlobal("fetch", mockProviders());
    const { user } = await login();
    for (const provider of ["classroom", "meet", "slack", "discord"] as const) {
      const config = connectorConfig(provider)!;
      expect(await completeConnectorOAuth(config, user.id, "code", "verifier")).toBe(true);
    }
    expect(await runConnectorText(parseConnectorText("Open from Classroom: next")!, user.id))
      .toMatchObject({ url: "https://classroom.google.com/c/123/a/456/details" });
    expect(await runConnectorText(parseConnectorText("Open from Meet: next")!, user.id))
      .toMatchObject({ url: "https://meet.google.com/abc-defg-hij" });
    const slack = await lookupConnector("slack", user.id, "#design checklist");
    expect(slack.items).toEqual([{ title: "Recent message in #design", url: "https://bodi.slack.com/archives/CDESIGN/p1234567890" }]);
    expect((await lookupConnector("slack", user.id, "#private")).items).toEqual([]);
    expect(await runConnectorText(parseConnectorText("Open from Discord: Shipmas")!, user.id))
      .toMatchObject({ url: "https://discord.com/channels/123456789012345678" });
    await db().deleteUser(user.id);
    expect(await db().connectorConnections(user.id)).toEqual([]);
  });
});
