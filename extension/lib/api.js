// Thin client for the Bodi API contract v1.0 (https://bodi-shipmas.vercel.app/api).
// Extension bearer tokens (be_…) come from POST /api/pair and live only in chrome.storage.local.

export const API_BASE = "https://bodi-shipmas.vercel.app/api";
export const SITE_URL = new URL(API_BASE).origin;

export class ApiError extends Error {
  constructor(status, code, message, request) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.request = request;
  }
}

async function call(path, { method = "GET", token, body } = {}) {
  const url = API_BASE + path;
  const request = { method, url };
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch (e) {
    throw new ApiError(0, "network", String(e?.message || e), request);
  }
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new ApiError(res.status, data?.error || data?.code || `http_${res.status}`, data?.message, request);
  return data;
}

export const api = {
  status: () => call("/status"),
  createSession: (task, duration) => call("/session", { method: "POST", body: { task, duration } }),
  judge: (token, body) => call("/judge", { method: "POST", token, body }),
  plan: (webToken, text) => call("/plan", { method: "POST", token: webToken, body: { text } }),
  pair: (pairingCode) => call("/pair", { method: "POST", body: { pairingCode } }),
  phoneInvite: (token, channel) => call("/phone/invite", { method: "POST", token, body: channel ? { channel } : undefined }),
  disconnectPhone: (token) => call("/phone", { method: "POST", token, body: { action: "disable" } }),
  session: (token) => call("/session", { token }),
  event: (token, type, data = {}, eventId = crypto.randomUUID(), occurredAt = new Date().toISOString()) =>
    call("/events", { method: "POST", token, body: { eventId, type, occurredAt, data } }),
  commands: (token) => call("/commands", { token }),
  ack: (token, id, status, error) => call("/commands/ack", { method: "POST", token, body: { id, status, error } }),
  agentStep: (token, body) => call("/agent", { method: "POST", token, body }),
  agentReply: (token, body) => call("/agent/reply", { method: "POST", token, body }),
  disconnect: (token) => call("/disconnect", { method: "POST", token, body: {} }),
};
