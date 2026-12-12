// End-to-end check of Bodi Vision in real Chromium with a fake camera.
// Usage: node scripts/e2e-vision.mjs <video.y4m> [--seconds 20] [--shot out.png] [--hidden]
// Loads the unpacked extension, opens the Vision page with ?autostart, and prints
// the state machine transitions, detected objects and any trigger.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

const ext = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const video = args[0] && !args[0].startsWith("--") ? resolve(args[0]) : null;
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const seconds = Number(opt("--seconds", 20));
const shot = opt("--shot", null);
const hidden = args.includes("--hidden");

const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "bodi-e2e-")), {
  headless: true,
  channel: "chromium", // full Chromium: the headless shell cannot load extensions
  args: [
    `--disable-extensions-except=${ext}`, `--load-extension=${ext}`,
    "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
    ...(video ? [`--use-file-for-fake-video-capture=${video}`] : []),
    "--no-sandbox", "--disable-dev-shm-usage",
  ],
  viewport: { width: 1280, height: 860 },
});
let [sw] = ctx.serviceWorkers();
sw ??= await ctx.waitForEvent("serviceworker");
const id = new URL(sw.url()).host;
console.log("extension id", id);

const page = await ctx.newPage();
const logs = [];
page.on("console", (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(`chrome-extension://${id}/vision/vision.html?autostart`);
await page.evaluate(() => {
  window.__states = [];
  window.__triggers = [];
  const wait = setInterval(() => {
    if (!window.__bodiVision) return;
    clearInterval(wait);
    window.__bodiVision.machine.on((e) => { if (e.type === "state") window.__states.push([Date.now(), e.state, e.reason || ""]); else window.__triggers.push(e); });
  }, 50);
});
if (hidden) { const other = await ctx.newPage(); await other.goto("about:blank"); await other.bringToFront(); }

const t0 = Date.now();
while (Date.now() - t0 < seconds * 1000) {
  await new Promise((r) => setTimeout(r, 2000));
  const s = await page.evaluate(() => ({ state: window.__bodiVision?.state, sig: window.__bodiVision?.signal, objs: window.__bodiVision?.objects?.map((o) => `${o.label}:${o.score.toFixed(2)}`) }));
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s`, s.state, s.sig ? `frameAge=${Date.now() - s.sig.t}ms` : "", s.sig ? `phone=${s.sig.confidence.toFixed(2)} held=${s.sig.held} headDown=${s.sig.headDown} stationary=${s.sig.stationary} engaged=${s.sig.engaged} | ${s.sig.reason}` : "no signal", "|", (s.objs || []).join(" "));
}
const res = await page.evaluate(() => ({ states: window.__states, triggers: window.__triggers, delegate: window.__bodiVision?.delegate, log: document.getElementById("sendLine")?.innerText || "", fps: document.getElementById("fps").innerText }));
console.log("delegate", res.delegate, "|", res.fps);
console.log("states", res.states.map(([t, s, r]) => `${s}${r ? ` (${r})` : ""}`).join(" → "));
console.log("triggers", JSON.stringify(res.triggers));
console.log("nudge log:", res.log.replace(/\n/g, " | "));
if (shot) { await page.bringToFront(); await page.waitForTimeout(600); await page.screenshot({ path: shot }); console.log("screenshot", shot); }
// Stop releases the camera
await page.evaluate(() => document.getElementById("stopBtn").click());
console.log("after stop:", await page.evaluate(() => window.__bodiVision.state));
const errs = logs.filter((l) => /error|pageerror/i.test(l));
if (errs.length) console.log("console errors:\n" + errs.slice(0, 15).join("\n"));
await ctx.close();
