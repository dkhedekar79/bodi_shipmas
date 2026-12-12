// Live check against https://bodi-shipmas.vercel.app: creates a short test session, pairs the
// extension through the popup, fires a Vision trigger, and reads the session feed back.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, cpSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
const { chromium } = createRequire(import.meta.url)("playwright");
// BODI_API=http://localhost:3000/api tests against a local `next dev` of web/ (a patched copy of the extension is used).
const API = process.env.BODI_API || "https://bodi-shipmas.vercel.app/api";
let ext = join(dirname(fileURLToPath(import.meta.url)), "..");
if (process.env.BODI_API) {
  const copy = mkdtempSync(join(tmpdir(), "bodi-ext-"));
  cpSync(ext, copy, { recursive: true, filter: (p) => !p.includes("node_modules") });
  const origin = new URL(API).origin;
  const sub = (f, a, b) => writeFileSync(join(copy, f), readFileSync(join(copy, f), "utf8").replaceAll(a, b));
  sub("lib/api.js", "https://bodi-shipmas.vercel.app/api", API);
  sub("manifest.json", "https://bodi-shipmas.vercel.app", origin);
  ext = copy;
}

const s = await (await fetch(`${API}/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ task: "Bodi Vision e2e test", duration: 5 }) })).json();
if (!s.pairingCode) throw new Error("session create failed: " + JSON.stringify(s));
console.log("session", s.sessionId, "code", s.pairingCode);

const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "bodi-pair-")), {
  headless: true, channel: "chromium",
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--no-sandbox", "--disable-dev-shm-usage"],
});
let [sw] = ctx.serviceWorkers(); sw ??= await ctx.waitForEvent("serviceworker");
const id = new URL(sw.url()).host;
const page = await ctx.newPage();
await page.goto(`chrome-extension://${id}/popup/popup.html`);
const paired = await page.evaluate((code) => chrome.runtime.sendMessage({ type: "pair", code }), s.pairingCode);
console.log("pair:", JSON.stringify(paired).slice(0, 120));
for (const kind of ["phone", "drift"]) {
  const r = await page.evaluate((kind) => chrome.runtime.sendMessage({ type: "vision:trigger", kind, confidence: 0.82, duration: 5, settings: { notify: true, sendEvents: true } }), kind);
  console.log(`trigger ${kind}:`, JSON.stringify(r));
}
await page.evaluate(() => chrome.runtime.sendMessage({ type: "vision:status", active: true, state: "monitoring" }));
const feed = await (await fetch(`${API}/session`, { headers: { authorization: `Bearer ${s.token}` } })).json();
console.log("connections:", JSON.stringify(feed.connections));
console.log("feed:", feed.events.map((e) => `${e.type}${e.data?.confidence ? `(${e.data.confidence},${e.data.duration}s)` : ""}${e.data?.kind ? `[${e.data.kind}:${e.data.delivery}]` : ""}`).join(", "));
// Web → extension command round trip
const cmd = await (await fetch(`${API}/commands`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${s.token}` }, body: JSON.stringify({ type: "start_break", payload: { duration: 5 } }) })).json();
await page.evaluate(() => chrome.runtime.sendMessage({ type: "refresh" }));
const after = await (await fetch(`${API}/session`, { headers: { authorization: `Bearer ${s.token}` } })).json();
console.log("command", cmd.id, "→ status", after.session.status, "| feed:", after.events.slice(0, 4).map((e) => e.type).join(", "));
await page.evaluate(() => chrome.runtime.sendMessage({ type: "session-event", eventType: "session_stopped" }));
await ctx.close();
