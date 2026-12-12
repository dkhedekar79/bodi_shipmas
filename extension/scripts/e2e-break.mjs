// After a break, Bodi Vision must turn the camera back on by itself.
// Usage: BODI_API=http://localhost:3999/api node scripts/e2e-break.mjs <video.y4m>
import { createRequire } from "node:module";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");
const API = process.env.BODI_API;
if (!API) throw new Error("set BODI_API to a local next dev, e.g. http://localhost:3999/api");
const video = resolve(process.argv[2]);
const copy = mkdtempSync(join(tmpdir(), "bodi-ext-"));
cpSync(join(dirname(fileURLToPath(import.meta.url)), ".."), copy, { recursive: true, filter: (p) => !p.includes("node_modules") && !p.includes("/dist") });
const sub = (f, a, b) => writeFileSync(join(copy, f), readFileSync(join(copy, f), "utf8").replaceAll(a, b));
sub("lib/api.js", "https://bodi-shipmas.vercel.app/api", API);
sub("manifest.json", "https://bodi-shipmas.vercel.app", new URL(API).origin);
const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "bodi-brk-")), {
  headless: true, channel: "chromium",
  args: [`--disable-extensions-except=${copy}`, `--load-extension=${copy}`, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${video}`, "--no-sandbox", "--disable-dev-shm-usage"],
});
let [sw] = ctx.serviceWorkers(); sw ??= await ctx.waitForEvent("serviceworker");
const id = new URL(sw.url()).host;
const hub = await ctx.newPage(); await hub.goto(`chrome-extension://${id}/options/options.html`);
const send = (m) => hub.evaluate((m) => chrome.runtime.sendMessage(m), m);
const vstate = async (p) => p.evaluate(() => window.__bodiVision?.state).catch(() => null);
const until = async (fn, ms = 40000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 500)); } return null; };
const vtab = () => ctx.pages().find((p) => p.url().includes("vision/vision.html"));
let fails = 0;
const check = (name, ok) => { console.log(ok ? "PASS" : "FAIL", name); if (!ok) fails++; };

await send({ type: "start-session", task: "e2e break", duration: 25, workspace: false });
for (const path of ["tab kept open", "tab closed during break"]) {
  let v = vtab();
  if (!v) { v = await ctx.newPage(); await v.goto(`chrome-extension://${id}/vision/vision.html?autostart`); }
  check(`${path}: vision starts`, !!(await until(async () => (await vstate(v)) === "monitoring")));
  await send({ type: "session-event", eventType: "break_started", data: { duration: 5 } });
  if (path === "tab kept open") check(`${path}: paused for the break`, !!(await until(async () => (await vstate(v)) === "paused", 10000)));
  else { await v.close(); await new Promise((r) => setTimeout(r, 800)); }
  // break ends: same event the timer, a text and the Studio button all end up posting
  const back = (await hub.evaluate(() => chrome.storage.local.get("breakResume"))).breakResume;
  check(`${path}: break remembered Vision was on`, back?.visionWasOn === true);
  await send({ type: "session-event", eventType: "session_started", data: { task: back.task, duration: back.minutesLeft } });
  const again = await until(() => vtab(), 10000);
  check(`${path}: a Vision tab is there after the break`, !!again);
  check(`${path}: camera and monitoring are back`, !!(again && await until(async () => (await vstate(again)) === "monitoring")));
}
await ctx.close();
process.exit(fails ? 1 : 0);
