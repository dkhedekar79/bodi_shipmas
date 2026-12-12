// Full user flow against a Bodi API (default: a local `next dev` of web/ on :3999):
// start a session from the popup (create + pair + planner workspace), get blocked on a
// distracting site, allow it for 5 minutes, and let the 1-minute focus timer roll into a break.
// Usage: BODI_API=http://localhost:3999/api node scripts/e2e-flow.mjs [--timer]
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, cpSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
const { chromium } = createRequire(import.meta.url)("playwright");
const API = process.env.BODI_API || "http://localhost:3999/api";
const src = join(dirname(fileURLToPath(import.meta.url)), "..");
const ext = mkdtempSync(join(tmpdir(), "bodi-ext-"));
cpSync(src, ext, { recursive: true, filter: (p) => !p.includes("node_modules") });
const sub = (f, a, b) => writeFileSync(join(ext, f), readFileSync(join(ext, f), "utf8").replaceAll(a, b));
sub("lib/api.js", "https://usebodi.vercel.app/api", API);
sub("manifest.json", "https://usebodi.vercel.app", new URL(API).origin);
sub("manifest.json", '"host_permissions": [', '"host_permissions": [\n    "http://localhost/*",');

const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "bodi-flow-")), {
  headless: true, channel: "chromium",
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--no-sandbox", "--disable-dev-shm-usage"],
});
let [sw] = ctx.serviceWorkers(); sw ??= await ctx.waitForEvent("serviceworker");
const id = new URL(sw.url()).host;
const popup = await ctx.newPage();
popup.on("pageerror", (e) => console.log("popup error:", e.message));
await popup.goto(`chrome-extension://${id}/popup/popup.html`);
await popup.fill("#task", "History essay");
if (process.argv.includes("--timer")) await popup.evaluate(() => { const b = document.querySelector("#dur button"); b.dataset.m = "1"; b.click(); });
await popup.click("#startBtn");
await popup.waitForSelector("#paired:not([hidden])", { timeout: 20000 });
console.log("popup:", (await popup.innerText("#paired")).replace(/\n/g, " | "));
const tabs = await popup.evaluate(() => chrome.tabs.query({}).then((t) => t.map((x) => x.pendingUrl || x.url)));
console.log("tabs:", tabs.join(", "));
const st = (await popup.evaluate(() => chrome.runtime.sendMessage({ type: "state" }))).data;
const web = st.pairing.webToken;

// Distracting site → blocked page (the site itself never needs to load)
const t = await ctx.newPage();
await t.goto("https://www.youtube.com/").catch(() => {});
await t.waitForURL(/blocked\.html/, { timeout: 10000 }).catch(() => {});
console.log("youtube →", t.url());
if (t.url().includes("blocked.html")) {
  console.log("blocked page:", (await t.innerText("main")).replace(/\n+/g, " | "));
  await t.click("#allow");
  await t.waitForTimeout(1500);
  console.log("after allow →", t.url().slice(0, 40));
}
const feed = async () => (await (await fetch(`${API}/session`, { headers: { authorization: `Bearer ${web}` } })).json());
let f = await feed();
console.log("status:", f.session.status, "| feed:", f.events.map((e) => e.type + (e.data?.domain ? `(${e.data.domain})` : "")).join(", "));

if (process.argv.includes("--timer")) {
  console.log("waiting for the 1-minute block to end…");
  await new Promise((r) => setTimeout(r, 75_000));
  f = await feed();
  console.log("status:", f.session.status, "| feed:", f.events.slice(0, 4).map((e) => e.type + (e.data?.kind ? `[${e.data.kind}]` : "")).join(", "));
}
await ctx.close();
