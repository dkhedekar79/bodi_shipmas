import "server-only";
import { createHmac } from "node:crypto";

// Merry Shipmas real-user counter. Sends only a keyed HMAC of the sender (never the raw number).
// Never throws, 3 s timeout, warns once per reason. Server-only env: MS_INGEST_KEY.
const PROJECT_ID = "bodi-your-ai-productivity-assistant-fcd17c";
const warned = new Set<string>();
const warnOnce = (reason: string) => {
  if (warned.has(reason)) return;
  warned.add(reason);
  console.warn(`Shipmas Linq tracking: ${reason}`);
};

export function trackShipmasUser(sender: unknown): Promise<unknown> {
  const key = (process.env.MS_INGEST_KEY || "").trim();
  const raw = String(sender || "").trim();
  if (!raw) return Promise.resolve();
  if (!key) {
    warnOnce("Set MS_INGEST_KEY on your server from Connect your app.");
    return Promise.resolve();
  }
  const digest = createHmac("sha256", key).update(`${PROJECT_ID}:linq:${raw}`).digest("hex");
  return fetch("https://app.merryshipmas.com/api/v1/public/users", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-MS-Ingest-Key": key },
    body: JSON.stringify({ project_id: PROJECT_ID, channel: "linq", hashed_person_id: `u_${digest.slice(0, 24)}` }),
    signal: AbortSignal.timeout(3000),
    redirect: "error",
  }).then((response) => {
    if (!response.ok) warnOnce("HTTP error. Check the project and ingest key.");
    return response;
  }).catch(() => warnOnce("Network error. Check server connectivity."));
}
