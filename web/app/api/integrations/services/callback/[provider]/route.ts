import { NextResponse, type NextRequest } from "next/server";
import { userFromRequest } from "@/lib/accounts";
import { completeConnectorOAuth, connectorConfig, connectorVerifier } from "@/lib/connector-oauth";
import { isConnector } from "@/lib/connector-types";

export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  if (!isConnector(provider)) return new NextResponse(null, { status: 404 });
  const config = connectorConfig(provider);
  const settings = new URL("/account", config?.origin ?? req.nextUrl.origin);
  settings.hash = "work-connections";
  const cookieName = `bodi_oauth_${provider}`;
  function finish(status: string) {
    settings.searchParams.set("connection", provider);
    settings.searchParams.set("result", status);
    const response = NextResponse.redirect(settings, 303);
    response.cookies.set(cookieName, "", { maxAge: 0, path: req.nextUrl.pathname });
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  }
  if (!config) return finish("unavailable");
  try {
    const user = await userFromRequest(req);
    const state = req.nextUrl.searchParams.get("state") ?? "";
    const cookie = req.cookies.get(cookieName)?.value ?? "";
    const verifier = user && connectorVerifier(config, user.id, cookie, state);
    if (!user || !verifier) return finish("invalid");
    if (req.nextUrl.searchParams.has("error")) return finish("cancelled");
    const code = req.nextUrl.searchParams.get("code");
    if (!code || code.length > 4096) return finish("invalid");
    return finish(await completeConnectorOAuth(config, user.id, code, verifier) ? "connected" : "already-connected");
  } catch { return finish("failed"); }
}
