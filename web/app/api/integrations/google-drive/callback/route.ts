import { NextResponse, type NextRequest } from "next/server";
import { userFromRequest } from "@/lib/accounts";
import { db } from "@/lib/db";
import { driveConfig, driveVerifier, finishDriveOAuth } from "@/lib/google-drive";
import { HttpError } from "@/lib/http";

export async function GET(req: NextRequest) {
  const config = driveConfig();
  const url = new URL(req.url);
  const settings = new URL("/account", config?.redirectUri ?? url.origin);
  settings.hash = "google-drive";
  const finish = (status: string) => {
    settings.searchParams.set("drive", status);
    const response = NextResponse.redirect(settings, 303);
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.cookies.set("bodi_drive_oauth", "", { maxAge: 0, path: url.pathname });
    return response;
  };
  if (!config) return finish("unavailable");
  try {
    const user = await userFromRequest(req);
    const state = url.searchParams.get("state") ?? "";
    const cookie = req.cookies.get("bodi_drive_oauth")?.value ?? "";
    const verifier = user && driveVerifier(config, user.id, cookie, state);
    if (!user || !verifier) return finish("expired");
    if (url.searchParams.has("error")) return finish("cancelled");
    const code = url.searchParams.get("code");
    if (!code || code.length > 4096) return finish("failed");
    if (!(await db().googleDriveConnection(user.id))) await finishDriveOAuth(config, user.id, code, verifier);
    return finish("connected");
  } catch (error) {
    return finish(error instanceof HttpError && error.code === "drive_consent" ? "cancelled" : "failed");
  }
}
