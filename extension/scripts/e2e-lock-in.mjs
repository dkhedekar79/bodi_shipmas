// Run next dev in web/ first. BODI_API=http://localhost:3127/api node scripts/e2e-lock-in.mjs
import assert from "node:assert/strict";
import { mkdtempSync, cpSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const api = process.env.BODI_API || "http://localhost:3127/api";
const origin = new URL(api).origin;
const scratch = mkdtempSync(join(tmpdir(), "bodi-lock-in-e2e-"));
const extension = join(scratch, "extension");
cpSync(join(dirname(fileURLToPath(import.meta.url)), ".."), extension, {
  recursive: true, filter: path => !/\/(?:node_modules|dist)(?:\/|$)/.test(path),
});
for (const name of ["lib/api.js", "manifest.json"]) {
  const path = join(extension, name);
  writeFileSync(path, readFileSync(path, "utf8").replaceAll("https://bodi-shipmas.vercel.app", origin));
}

let browser;
try {
  browser = await chromium.launchPersistentContext(join(scratch, "profile"), {
    headless: true, channel: "chromium", executablePath: process.env.BODI_CHROMIUM,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  const start = await browser.request.post(`${api}/start`, { data: { acceptTerms: true, name: "Test workspace" } });
  assert.equal(start.status(), 201);
  const setup = await browser.request.patch(`${api}/me`, { headers: { Origin: origin }, data: { onboarded: true } });
  assert.equal(setup.status(), 200);
  const { pairingCode } = await (await browser.request.post(`${api}/pair/code`, { headers: { Origin: origin } })).json();
  const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent("serviceworker");
  const popup = await browser.newPage();
  await popup.goto(new URL("popup/popup.html", worker.url()).href);
  await popup.locator(".paircode summary").click();
  await popup.locator("#code").fill(pairingCode);
  await popup.locator("#pairBtn").click();
  await popup.locator(".paircode").waitFor({ state: "hidden" });
  // A preference saved by an old extension must not disable lock-in blocking.
  await worker.evaluate(() => chrome.storage.local.set({ siteMode: "nudge" }));

  await browser.route("https://www.youtube.com/**", route => route.fulfill({
    contentType: "text/html", body: "<title>Distraction fixture</title><main>Random shorts</main>",
  }));
  const distraction = await browser.newPage();
  await distraction.goto("https://www.youtube.com/shorts/fixture");
  assert.match(distraction.url(), /youtube\.com/);
  const dashboard = await browser.newPage();
  await dashboard.goto(origin + "/dashboard");
  await dashboard.bringToFront();
  const task = dashboard.getByPlaceholder("e.g. Review cell respiration");
  await task.fill("Chemistry revision");
  assert.equal(await dashboard.getByText("Open work tabs and block distractions").count(), 0);
  const tabCount = browser.pages().length;
  await dashboard.getByRole("button", { name: "Start orbit" }).click();
  await dashboard.getByRole("heading", { name: "Chemistry revision" }).waitFor();
  assert.equal(browser.pages().length, tabCount, "starting focus must not open tabs");
  assert.equal(await dashboard.getByRole("button", { name: /Sound/ }).count(), 0);
  assert.equal(await dashboard.locator("bodi-floating-pet").count(), 0);
  await dashboard.getByRole("button", { name: "Ask Bodi" }).waitFor();
  await distraction.bringToFront();
  await distraction.waitForURL(/chrome-extension:\/\/.*\/blocked\/blocked\.html/, { timeout: 15000 });
  assert.equal(browser.pages().length, tabCount, "the blocker must reuse the distracting tab");

  await popup.bringToFront();
  await popup.getByRole("heading", { name: "Chemistry revision" }).waitFor();
  const timer = popup.getByRole("timer");
  const initialTime = await timer.innerText();
  assert.match(initialTime, /^\d{2}:\d{2}$/);
  await popup.waitForFunction(time => document.getElementById("time").textContent !== time, initialTime);
  await popup.getByRole("button", { name: "5 min break" }).click();
  await popup.getByText("On a break", { exact: true }).waitFor();
  assert.match(await timer.innerText(), /^(05:00|04:\d{2})$/);
  await popup.getByRole("button", { name: "End session" }).click();
  await popup.getByRole("button", { name: "Lock in" }).waitFor();
  const { session } = await (await browser.request.get(`${api}/session`)).json();
  assert.equal(session.status, "stopped");
  console.log("Dashboard lock-in opened no tabs and reused the distracting tab. The popup counted down, started a break and ended the shared session.");
} finally {
  await browser?.close();
  rmSync(scratch, { recursive: true, force: true });
}
