import { NextResponse } from "next/server";
import { requireUser } from "@/lib/accounts";
import { db } from "@/lib/db";
import { beginDriveOAuth, disconnectDrive, driveAccessToken, driveConfig, listDriveFiles, requireDriveConfig } from "@/lib/google-drive";
import { HttpError, json, rateLimit, readJson, route } from "@/lib/http";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  if (!driveConfig()) return json({ enabled: false, connected: false });
  const connection = await db().googleDriveConnection(user.id);
  return json({ enabled: true, connected: !!connection });
});

export const POST = route(async (req) => {
  const user = await requireUser(req);
  rateLimit(req, `drive:${user.id}`, 30, 60_000);
  const config = requireDriveConfig();
  const { action } = await readJson(req);
  const connection = await db().googleDriveConnection(user.id);
  if (action === "connect") {
    if (connection) throw new HttpError(409, "already_connected", "Disconnect the current Google account first.");
    if (new URL(req.headers.get("origin")!).origin !== new URL(config.redirectUri).origin) {
      throw new HttpError(409, "drive_origin", "Open Bodi on its configured website to connect Google Drive.");
    }
    const { url, cookie } = beginDriveOAuth(config, user.id);
    const response = NextResponse.json({ url });
    response.cookies.set("bodi_drive_oauth", cookie, {
      httpOnly: true, sameSite: "lax", secure: new URL(config.redirectUri).protocol === "https:", maxAge: 600,
      path: "/api/integrations/google-drive/callback",
    });
    return response;
  }
  if (action !== "picker" && action !== "files") throw new HttpError(400, "invalid_action");
  if (!connection) throw new HttpError(409, "drive_not_connected", "Connect Google Drive first.");
  const token = await driveAccessToken(config, user.id, connection);
  return action === "picker"
    ? json({ token, key: config.pickerKey, projectNumber: config.projectNumber })
    : json(await listDriveFiles(token));
});

export const DELETE = route(async (req) => {
  const user = await requireUser(req);
  rateLimit(req, `drive:${user.id}`, 30, 60_000);
  return json({ revoked: await disconnectDrive(user.id) });
});
