import "server-only";
import { createHmac } from "node:crypto";

// Merry Shipmas real-user counter. Sends only a keyed HMAC of the sender (never the raw number).
// No-op unless MS_INGEST_KEY is set (server-only env). Never throws, 3 s timeout.
export function trackShipmasUser(sender: unknown): Promise<void> {
  const key = (process.env.MS_INGEST_KEY || "").trim();
  const raw = String(sender || "").trim();
  if (!key || !raw) return Promise.resolve();
  const digest = createHmac("sha256", key).update(`bodi-your-ai-productivity-assistant-fcd17c:linq:${raw}`).digest("hex");
  return fetch("https://app.merryshipmas.com/api/v1/public/users", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-MS-Ingest-Key": key },
    body: JSON.stringify({ project_id: "bodi-your-ai-productivity-assistant-fcd17c", channel: "linq", hashed_person_id: `u_${digest.slice(0, 24)}` }),
    signal: AbortSignal.timeout(3000),
    redirect: "error",
  }).then(() => {}, () => {});
}
