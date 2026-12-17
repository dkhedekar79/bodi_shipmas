import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST, DELETE } from "@/app/api/integrations/google-drive/route";
import { GET as callback } from "@/app/api/integrations/google-drive/callback/route";
import { startLogin } from "@/lib/accounts";
import { db } from "@/lib/db";
import { runDriveText, parseDriveText } from "@/lib/drive-text";
import { DRIVE_MIME } from "@/lib/google-drive";

const origin = "http://localhost:3000";
const endpoint = origin + "/api/integrations/google-drive";
const redirect = endpoint + "/callback";

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("SUPABASE_URL", "");
  vi.stubEnv("GOOGLE_DRIVE_CLIENT_ID", "oauth-client");
  vi.stubEnv("GOOGLE_DRIVE_CLIENT_SECRET", "oauth-secret");
  vi.stubEnv("GOOGLE_DRIVE_TOKEN_KEY", "f1".repeat(32));
  vi.stubEnv("GOOGLE_DRIVE_REDIRECT_URI", redirect);
  vi.stubEnv("GOOGLE_DRIVE_PICKER_KEY", "picker-key");
  vi.stubEnv("GOOGLE_DRIVE_PROJECT_NUMBER", "123456");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

async function login() {
  const user = await db().createUser({ name: null, terms_version: "test", terms_accepted_at: new Date().toISOString() });
  const response = await startLogin(new Response(), user.id);
  const cookie = response.headers.getSetCookie()[0].split(";")[0];
  async function post(action: string) {
    return POST(new Request(endpoint, { method: "POST", headers: { host: "localhost:3000", origin, cookie }, body: JSON.stringify({ action }) }));
  }
  return { user, cookie, post };
}

describe("Google Drive connection", () => {
  it("uses per-file consent, binds OAuth to the initiating workspace and keeps the refresh token server-side", async () => {
    const { user, cookie, post } = await login();
    const stranger = await login();
    expect((await stranger.post("files")).status).toBe(409);

    const start = await post("connect");
    expect(start.status).toBe(200);
    const url = new URL((await start.json()).url);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/drive.file");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const state = url.searchParams.get("state");
    const stateCookie = start.headers.getSetCookie()[0].split(";")[0];
    const complete = (authCookie: string, value: string | null = state) => callback(new NextRequest(
      `${redirect}?state=${value}&code=code-from-google`, { headers: { cookie: `${authCookie}; ${stateCookie}` } },
    ));
    const fetch = vi.fn(async (url: URL | string, opts?: RequestInit) => {
      if (String(url).endsWith("/revoke")) {
        expect(String(opts?.body)).toContain("token=private-refresh");
        return new Response();
      }
      if (String(url).endsWith("/token")) {
        const params = new URLSearchParams(String(opts?.body));
        if (params.get("grant_type") === "authorization_code") {
          expect(params.get("code_verifier")?.length).toBe(64);
          return Response.json({
            access_token: "access", refresh_token: "private-refresh", scope: "https://www.googleapis.com/auth/drive.file",
          });
        }
        expect(params.get("refresh_token")).toBe("private-refresh");
        return Response.json({ access_token: "access" });
      }
      expect(new Headers(opts?.headers).get("authorization")).toBe("Bearer access");
      if (String(url).includes("/export")) return new Response("Cell biology notes\nCells contain organelles.");
      return Response.json({ files: [
        { id: "doc-bi", name: "Biology Notes", mimeType: DRIVE_MIME.doc },
        { id: "slides", name: "Biology Week 4", mimeType: DRIVE_MIME.slides },
      ] });
    });
    vi.stubGlobal("fetch", fetch);
    expect((await complete(stranger.cookie)).headers.get("location")).toContain("drive=expired");
    expect((await complete(cookie, "swapped")).headers.get("location")).toContain("drive=expired");
    expect(fetch).not.toHaveBeenCalled();
    expect((await complete(cookie)).headers.get("location")).toContain("drive=connected");
    expect((await db().googleDriveConnection(user.id))?.encrypted_token).not.toContain("private-refresh");
    expect(await (await GET(new Request(endpoint, { headers: { cookie } }))).json()).toEqual({ enabled: true, connected: true });
    expect(await (await post("picker")).json()).toEqual({ token: "access", key: "picker-key", projectNumber: "123456" });
    expect((await (await post("files")).json()).files).toHaveLength(2);
    expect(await runDriveText(parseDriveText("Open Biology Notes from my Google Drive and focus for 25 minutes")!, user.id))
      .toMatchObject({ file: { url: "https://docs.google.com/document/d/doc-bi/edit" }, duration: 25 });
    expect(await runDriveText(parseDriveText("Read from Drive: Biology Notes")!, user.id))
      .toMatchObject({ reply: expect.stringContaining("Cells contain organelles.") });
    expect(await runDriveText(parseDriveText("Open from Drive: Biology")!, user.id))
      .toMatchObject({ reply: expect.stringContaining("Biology Week 4") });
    expect(await runDriveText(parseDriveText("Find in Drive: Biology")!, stranger.user.id))
      .toMatchObject({ reply: expect.stringContaining("Connect Google Drive") });
    const deleted = await DELETE(new Request(endpoint, { method: "DELETE", headers: { host: "localhost:3000", origin, cookie } }));
    expect(await deleted.json()).toEqual({ revoked: true });
    expect(await db().googleDriveConnection(user.id)).toBeNull();
  });
});
