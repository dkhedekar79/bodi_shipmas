import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { safeEqual } from "./auth";
import { seal, unseal } from "./connector-crypto";
import { connectorNames, type Connector } from "./connector-types";
import { db, type ConnectorConnection } from "./db";
import { HttpError } from "./http";

const google = {
  authorize: "https://accounts.google.com/o/oauth2/v2/auth",
  token: "https://oauth2.googleapis.com/token",
  revoke: "https://oauth2.googleapis.com/revoke",
};

const providers = {
  classroom: {
    ...google, prefix: "GOOGLE_CLASSROOM",
    scopes: ["https://www.googleapis.com/auth/classroom.courses.readonly", "https://www.googleapis.com/auth/classroom.coursework.me.readonly"],
  },
  meet: {
    ...google, prefix: "GOOGLE_MEET",
    scopes: ["https://www.googleapis.com/auth/calendar.events.readonly"],
  },
  slack: {
    prefix: "SLACK", authorize: "https://slack.com/oauth/v2/authorize", token: "https://slack.com/api/oauth.v2.access",
    revoke: "https://slack.com/api/auth.revoke", scopes: ["channels:read", "channels:history"],
  },
  discord: {
    prefix: "DISCORD", authorize: "https://discord.com/oauth2/authorize", token: "https://discord.com/api/oauth2/token",
    revoke: "https://discord.com/api/oauth2/token/revoke", scopes: ["guilds"],
  },
};

export function connectorConfig(provider: Connector) {
  const settings = providers[provider];
  const clientId = process.env[`${settings.prefix}_CLIENT_ID`];
  const clientSecret = process.env[`${settings.prefix}_CLIENT_SECRET`];
  const origin = process.env.BODI_CONNECTOR_ORIGIN;
  const secret = process.env.BODI_CONNECTOR_TOKEN_KEY;
  if (!clientId || !clientSecret || !origin || !secret || !/^[a-f0-9]{64}$/i.test(secret)) return null;
  let base: URL;
  try { base = new URL(origin); } catch { return null; }
  if (base.origin !== origin || (base.protocol !== "https:" && !(base.protocol === "http:" && base.hostname === "localhost"))) return null;
  const callbackPath = `/api/integrations/services/callback/${provider}`;
  return { ...settings, provider, clientId, clientSecret, origin, callbackPath,
    redirectUri: origin + callbackPath, key: Buffer.from(secret, "hex") };
}

type Config = NonNullable<ReturnType<typeof connectorConfig>>;
type Credentials = { access: string; refresh?: string; expiresAt?: number; team?: string };
type OAuthResponse = {
  access_token?: string; refresh_token?: string; expires_in?: number; scope?: string;
  ok?: boolean; error?: string; authed_user?: OAuthResponse; team?: { id?: string };
  is_enterprise_install?: boolean;
};

const binding = (userId: string, provider: Connector) => `${provider}:${userId}`;

export function startConnectorOAuth(config: Config, userId: string) {
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const url = new URL(config.authorize);
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri, response_type: "code", state,
  }).toString();
  if (config.provider === "slack") {
    url.searchParams.set("user_scope", config.scopes.join(","));
  } else {
    url.searchParams.set("scope", config.scopes.join(" "));
  }
  if (config.authorize === google.authorize) {
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent select_account");
    url.searchParams.set("code_challenge", createHash("sha256").update(verifier).digest("base64url"));
    url.searchParams.set("code_challenge_method", "S256");
  }
  const cookie = seal(JSON.stringify({ state, verifier, expires: Date.now() + 600_000 }), config.key, `oauth:${binding(userId, config.provider)}`);
  return { url: url.href, cookie };
}

export function connectorVerifier(config: Config, userId: string, cookie: string, state: string) {
  try {
    const data = JSON.parse(unseal(cookie, config.key, `oauth:${binding(userId, config.provider)}`)) as
      { state: string; verifier: string; expires: number };
    return data.expires > Date.now() && safeEqual(data.state, state) ? data.verifier : null;
  } catch { return null; }
}

async function exchange(config: Config, params: Record<string, string>, previous?: Credentials): Promise<Credentials> {
  const response = await fetch(config.token, {
    method: "POST", body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...params }),
    cache: "no-store", signal: AbortSignal.timeout(6500),
  });
  const data = await response.json() as OAuthResponse;
  const token = config.provider === "slack" && (!previous || data.authed_user) ? data.authed_user : data;
  if (!response.ok || data.ok === false || !token?.access_token) {
    if (["invalid_grant", "invalid_refresh_token", "access_denied", "token_revoked"].includes(data.error ?? "")) {
      throw new HttpError(409, "connector_expired", `Reconnect ${connectorNames[config.provider]} in Bodi Settings.`);
    }
    throw new HttpError(502, "connector_failed", `Couldn’t authorize ${connectorNames[config.provider]}.`);
  }
  const granted = new Set(token.scope?.split(/[\s,]+/));
  // Google's consent console canonicalizes the student's read-only coursework scope to this alias.
  if (config.provider === "classroom" && granted.has("https://www.googleapis.com/auth/classroom.student-submissions.me.readonly")) {
    granted.add("https://www.googleapis.com/auth/classroom.coursework.me.readonly");
  }
  if ((!previous || token.scope) && !config.scopes.every(scope => granted.has(scope))) {
    throw new HttpError(403, "connector_consent", "The required read permissions weren’t granted.");
  }
  const team = data.team?.id ?? previous?.team;
  if (config.provider === "slack" && (!team || !/^[A-Z0-9]+$/.test(team) || data.is_enterprise_install)) {
    throw new HttpError(400, "connector_workspace", "Connect Slack to an individual workspace.");
  }
  const refresh = token.refresh_token ?? previous?.refresh;
  if (config.authorize === google.authorize && !refresh) {
    throw new HttpError(403, "connector_consent", "Allow ongoing access to finish connecting Google.");
  }
  return {
    access: token.access_token, refresh, team,
    expiresAt: token.expires_in ? Date.now() + token.expires_in * 1000 : undefined,
  };
}

function encrypt(config: Config, userId: string, credentials: Credentials) {
  return seal(JSON.stringify(credentials), config.key, `token:${binding(userId, config.provider)}`);
}

function decrypt(config: Config, userId: string, connection: ConnectorConnection): Credentials {
  return JSON.parse(unseal(connection.encrypted_token, config.key, `token:${binding(userId, config.provider)}`)) as Credentials;
}

export async function completeConnectorOAuth(config: Config, userId: string, code: string, verifier: string) {
  const tokens = await exchange(config, {
    grant_type: "authorization_code", redirect_uri: config.redirectUri, code,
    ...(config.authorize === google.authorize && { code_verifier: verifier }),
  });
  return db().connectService(userId, { id: randomUUID(), provider: config.provider, encrypted_token: encrypt(config, userId, tokens) });
}

export async function connectorAccess(config: Config, userId: string, connection: ConnectorConnection) {
  const tokens = decrypt(config, userId, connection);
  if (tokens.expiresAt === undefined || tokens.expiresAt - Date.now() > 45_000) return tokens;
  if (!tokens.refresh) throw new HttpError(409, "connector_expired", `Reconnect ${connectorNames[config.provider]} in Bodi Settings.`);
  // A provider may rotate the refresh token. Only replace the credential we read, and never revive a disconnected account.
  try {
    const renewed = await exchange(config, { grant_type: "refresh_token", refresh_token: tokens.refresh }, tokens);
    if (await db().updateServiceToken(userId, connection, encrypt(config, userId, renewed))) return renewed;
  } catch (error) {
    const current = (await db().connectorConnections(userId)).find(row => row.id === connection.id);
    if (!current || current.encrypted_token === connection.encrypted_token) throw error;
    return decrypt(config, userId, current);
  }
  const current = (await db().connectorConnections(userId)).find(row => row.id === connection.id);
  if (!current) throw new HttpError(409, "connector_disconnected", "The connection was removed.");
  return decrypt(config, userId, current);
}

export async function revokeConnector(userId: string, connection: ConnectorConnection) {
  const config = connectorConfig(connection.provider);
  if (!config) return false;
  try {
    const tokens = decrypt(config, userId, connection);
    const slack = config.provider === "slack";
    const body = slack ? undefined : new URLSearchParams({
      token: tokens.refresh ?? tokens.access,
      ...(config.provider === "discord" && { client_id: config.clientId, client_secret: config.clientSecret }),
    });
    const response = await fetch(config.revoke, {
      method: "POST", body, headers: slack ? { authorization: `Bearer ${tokens.access}` } : undefined,
      signal: AbortSignal.timeout(4000),
    });
    return response.ok && (!slack || (await response.json()).ok === true);
  } catch { return false; }
}
