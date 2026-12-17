import { NextResponse } from "next/server";
import { requireUser } from "@/lib/accounts";
import { db } from "@/lib/db";
import { CONNECTORS, isConnector } from "@/lib/connector-types";
import { lookupConnector } from "@/lib/connector-content";
import { connectorConfig, revokeConnector, startConnectorOAuth } from "@/lib/connector-oauth";
import { HttpError, json, rateLimit, readJson, route } from "@/lib/http";

export const GET = route(async req => {
  const user = await requireUser(req);
  const enabled = CONNECTORS.filter(provider => connectorConfig(provider));
  const connected = enabled.length ? (await db().connectorConnections(user.id)).map(row => row.provider) : [];
  return json({ enabled, connected });
});

export const POST = route(async req => {
  const user = await requireUser(req);
  rateLimit(req, `services:${user.id}`, 25, 60_000);
  const { action, provider, query } = await readJson(req);
  if (!isConnector(provider)) throw new HttpError(400, "invalid_provider");
  if (action === "disconnect") {
    const connection = await db().disconnectService(user.id, provider);
    return json({ revoked: !connection || await revokeConnector(user.id, connection) });
  }
  const config = connectorConfig(provider);
  if (!config) throw new HttpError(503, "connector_disabled", "This connection isn’t available on this installation.");
  if (action === "lookup") {
    const result = await lookupConnector(provider, user.id, typeof query === "string" ? query.trim().slice(0, 160) : "");
    return json({ items: result.items, limited: result.limited });
  }
  if (action !== "connect") throw new HttpError(400, "invalid_action");
  if (req.headers.get("origin") !== config.origin) throw new HttpError(403, "connector_origin", "Open Bodi on its configured website to connect.");
  if ((await db().connectorConnections(user.id)).some(row => row.provider === provider)) {
    throw new HttpError(409, "connector_exists", "Disconnect the current account first.");
  }
  const { url, cookie } = startConnectorOAuth(config, user.id);
  const response = NextResponse.json({ url });
  response.cookies.set(`bodi_oauth_${provider}`, cookie, { httpOnly: true, sameSite: "lax",
    secure: config.origin.startsWith("https:"), maxAge: 600, path: config.callbackPath });
  return response;
});
