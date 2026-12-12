// Context-aware sites, end to end, against a local web/ (BODI_API) and a fake "www.youtube.com"
// served locally over HTTPS (see the --host-resolver-rules below). Starts a "History essay" block
// from the popup, then visits an on-task video, an off-task video and Shorts.
// Usage: BODI_API=http://localhost:3999/api FAKE_YT=127.0.0.1:8443 node scripts/e2e-context.mjs
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, cpSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
const { chromium } = createRequire(import.meta.url)("playwright");
const API = process.env.BODI_API || "http://localhost:3999/api";
const YT = process.env.FAKE_YT || "127.0.0.1:8443";
const src = join(dirname(fileURLToPath(import.meta.url)), "..");
const ext = mkdtempSync(join(tmpdir(), "bodi-ext-"));
cpSync(src, ext, { recursive: true, filter: (p) => !p.includes("node_modules") });
const sub = (f, a, b) => writeFileSync(join(ext, f), readFileSync(join(ext, f), "utf8").replaceAll(a, b));
sub("lib/api.js", "https://bodi-shipmas.vercel.app/api", API);
sub("manifest.json", "https://bodi-shipmas.vercel.app", new URL(API).origin);

const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "bodi-ctx-")), {
  headless: true, channel: "chromium", ignoreHTTPSErrors: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--no-sandbox", "--disable-dev-shm-usage",
    `--host-resolver-rules=MAP www.youtube.com ${YT}`, "--no-proxy-server", "--ignore-certificate-errors"],
});
let [sw] = ctx.serviceWorkers(); sw ??= await ctx.waitForEvent("serviceworker");
const id = new URL(sw.url()).host;
const popup = await ctx.newPage();
await popup.goto(`chrome-extension://${id}/popup/popup.html`);
await popup.fill("#task", "History essay on the French Revolution");
await popup.uncheck("#workspace");
await popup.click("#startBtn");
await popup.waitForSelector("#paired:not([hidden])", { timeout: 20000 });
console.log("session started");

const port = YT.split(":")[1];
const tab = await ctx.newPage();
async function visit(path, waitMs = 4000) {
  await tab.goto(`https://www.youtube.com:${port}${path}`).catch((e) => console.log("nav error", e.message));
  await tab.waitForTimeout(waitMs);
  const why = (await popup.evaluate(() => chrome.runtime.sendMessage({ type: "context:why" }))).data;
  console.log(`${path.padEnd(18)} → ${tab.url().includes("blocked.html") ? "BLOCKED" : "open"} | ${why ? `${why.verdict}: ${why.reasons.join("; ")}` : "no judgement"}`);
  if (tab.url().includes("blocked.html")) console.log("   blocked page says:", (await tab.innerText("#why")).replace(/\n/g, " | "));
}
await visit("/watch?v=1");
await visit("/watch?v=2", 2000);
await tab.waitForTimeout(25000); // dwell on the random video
console.log("after 25s on the random video:", tab.url().includes("blocked.html") ? "BLOCKED" : "still open");
await visit("/shorts/abc");
if (tab.url().includes("blocked.html")) {
  await tab.click("#allow");
  await tab.waitForTimeout(3000);
  console.log("after 'It's for my task' →", tab.url().replace(/:\d+/, ""), "(allowed for this session)");
}
await ctx.close();
