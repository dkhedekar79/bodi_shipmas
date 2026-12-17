import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { safeEqual } from "./auth";
import { db, type GoogleDriveConnection } from "./db";
import { HttpError } from "./http";

const SCOPE = "https://www.googleapis.com/auth/drive.file";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const FILES_URL = "https://www.googleapis.com/drive/v3/files";

export const DRIVE_MIME = {
  doc: "application/vnd.google-apps.document",
  slides: "application/vnd.google-apps.presentation",
  pdf: "application/pdf",
} as const;

export type DriveFile = { id: string; name: string; mimeType: string; url: string };

export function driveConfig() {
  const env = process.env;
  const { GOOGLE_DRIVE_CLIENT_ID: clientId, GOOGLE_DRIVE_CLIENT_SECRET: clientSecret,
    GOOGLE_DRIVE_REDIRECT_URI: redirectUri, GOOGLE_DRIVE_PICKER_KEY: pickerKey,
    GOOGLE_DRIVE_PROJECT_NUMBER: projectNumber, GOOGLE_DRIVE_TOKEN_KEY: secret } = env;
  if (!clientId || !clientSecret || !redirectUri || !pickerKey || !projectNumber || !/^[a-f0-9]{64}$/i.test(secret ?? "")) return null;
  let url: URL;
  try { url = new URL(redirectUri); } catch { return null; }
  if (url.pathname !== "/api/integrations/google-drive/callback" || url.search || url.hash || url.username || url.password ||
      (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "localhost"))) return null;
  return { clientId, clientSecret, redirectUri, pickerKey, projectNumber, key: Buffer.from(secret!, "hex") };
}

type Config = NonNullable<ReturnType<typeof driveConfig>>;

export function requireDriveConfig() {
  const config = driveConfig();
  if (!config) throw new HttpError(503, "drive_disabled", "Google Drive isn’t available on this installation yet.");
  return config;
}

function seal(value: string, key: Buffer, purpose: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(purpose));
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
}

function unseal(value: string, key: Buffer, purpose: string) {
  const data = Buffer.from(value, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
  decipher.setAAD(Buffer.from(purpose));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
}

export function beginDriveOAuth(config: Config, userId: string) {
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri, response_type: "code",
    scope: SCOPE, access_type: "offline", prompt: "consent select_account", state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  }).toString();
  const cookie = seal(JSON.stringify({ state, verifier, expires: Date.now() + 600_000 }), config.key, `oauth:${userId}`);
  return { url: url.href, cookie };
}

export function driveVerifier(config: Config, userId: string, cookie: string, state: string): string | null {
  try {
    const pending = JSON.parse(unseal(cookie, config.key, `oauth:${userId}`)) as { state: string; verifier: string; expires: number };
    return pending.expires > Date.now() && safeEqual(pending.state, state) ? pending.verifier : null;
  } catch {
    return null;
  }
}

async function tokenRequest(config: Config, params: Record<string, string>) {
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...params }),
    cache: "no-store", signal: AbortSignal.timeout(6000),
  });
  const data = await response.json() as { access_token?: string; refresh_token?: string; scope?: string; error?: string };
  if (data.error === "invalid_grant" && params.grant_type === "refresh_token") {
    throw new HttpError(409, "drive_expired", "Google access expired. Disconnect and reconnect Google Drive in Bodi Settings.");
  }
  if (!response.ok || !data.access_token) throw new HttpError(502, "drive_unavailable", "Google Drive couldn’t respond. Try again.");
  return data;
}

export async function finishDriveOAuth(config: Config, userId: string, code: string, verifier: string) {
  const tokens = await tokenRequest(config, {
    code, code_verifier: verifier, grant_type: "authorization_code", redirect_uri: config.redirectUri,
  });
  if (!tokens.refresh_token || !tokens.scope?.split(/\s+/).includes(SCOPE)) {
    throw new HttpError(400, "drive_consent", "Allow file access to connect Google Drive.");
  }
  return db().connectGoogleDrive(userId, {
    id: randomUUID(), encrypted_token: seal(tokens.refresh_token, config.key, `refresh:${userId}`),
  });
}

export async function driveAccessToken(config: Config, userId: string, connection: GoogleDriveConnection) {
  const refreshToken = unseal(connection.encrypted_token, config.key, `refresh:${userId}`);
  const data = await tokenRequest(config, { refresh_token: refreshToken, grant_type: "refresh_token" });
  return data.access_token!;
}

/** Local access is removed before attempting to revoke the grant at Google. */
export async function disconnectDrive(userId: string) {
  const connection = await db().disconnectGoogleDrive(userId);
  if (!connection) return true;
  const config = driveConfig();
  if (!config) return false;
  try {
    const token = unseal(connection.encrypted_token, config.key, `refresh:${userId}`);
    const response = await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST", body: new URLSearchParams({ token }), signal: AbortSignal.timeout(4000),
    });
    return response.ok || (response.status === 400 && (await response.json()).error === "invalid_token");
  } catch {
    return false;
  }
}

async function driveRequest(url: URL, token: string) {
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(6000),
  });
  if (response.status === 401) throw new HttpError(409, "drive_expired", "Google access expired. Reconnect Google Drive in Bodi Settings.");
  if (response.status === 403 || response.status === 404) {
    throw new HttpError(403, "drive_forbidden", "Google Drive denied access. Check that you still have access to the file.");
  }
  if (!response.ok) throw new HttpError(502, "drive_unavailable", "Google Drive couldn’t respond. Try again.");
  return response;
}

export async function listDriveFiles(token: string) {
  const files: DriveFile[] = [];
  const url = new URL(FILES_URL);
  const types = Object.values(DRIVE_MIME).map(type => `mimeType = '${type}'`).join(" or ");
  url.search = new URLSearchParams({
    q: `trashed = false and (${types})`, fields: "nextPageToken,files(id,name,mimeType,resourceKey)",
    orderBy: "name_natural", pageSize: "100", includeItemsFromAllDrives: "true", supportsAllDrives: "true",
  }).toString();
  for (let page = 0; page < 5; page++) {
    const result = await (await driveRequest(url, token)).json() as {
      files?: { id: string; name: string; mimeType: string; resourceKey?: string }[];
      nextPageToken?: string;
    };
    for (const file of result.files ?? []) {
      if (!/^[\w-]{1,200}$/.test(file.id) || typeof file.name !== "string") continue;
      const origin = file.mimeType === DRIVE_MIME.doc ? "https://docs.google.com/document/d/"
        : file.mimeType === DRIVE_MIME.slides ? "https://docs.google.com/presentation/d/"
        : file.mimeType === DRIVE_MIME.pdf ? "https://drive.google.com/file/d/" : null;
      if (!origin) continue;
      const link = new URL(origin + file.id + (file.mimeType === DRIVE_MIME.pdf ? "/view" : "/edit"));
      if (file.resourceKey) link.searchParams.set("resourcekey", file.resourceKey);
      files.push({ id: file.id, name: file.name, mimeType: file.mimeType, url: link.href });
    }
    if (!result.nextPageToken) return { files, truncated: false };
    url.searchParams.set("pageToken", result.nextPageToken);
  }
  return { files, truncated: true };
}

export async function readDriveExcerpt(token: string, file: DriveFile) {
  const url = new URL(`${FILES_URL}/${encodeURIComponent(file.id)}/export`);
  url.searchParams.set("mimeType", "text/plain");
  const reader = (await driveRequest(url, token)).body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let excerpt = "";
  try {
    for (let chunks = 0; chunks < 8 && excerpt.length < 600; chunks++) {
      const result = await reader.read();
      if (result.done) break;
      excerpt += decoder.decode(result.value.subarray(0, 4096), { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return excerpt.replace(/\s+/g, " ").trim().slice(0, 600);
}
