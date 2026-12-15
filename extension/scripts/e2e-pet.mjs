// Web test server: NEBIUS_API_KEY=test NEBIUS_MODEL_ID=test NEBIUS_BASE_URL=http://127.0.0.1:4014/v1 npm run dev -- -p 3127
// Test from extension/: BODI_API=http://localhost:3127/api node scripts/e2e-pet.mjs
import assert from "node:assert/strict";
import { mkdtempSync, cpSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const api = process.env.BODI_API || "http://localhost:3127/api";
const origin = new URL(api).origin;
const scratch = mkdtempSync(join(tmpdir(), "bodi-pet-e2e-"));
const copy = join(scratch, "extension");
cpSync(join(dirname(fileURLToPath(import.meta.url)), ".."), copy, {
  recursive: true, filter: path => !/\/(?:node_modules|dist)(?:\/|$)/.test(path),
});
for (const name of ["lib/api.js", "manifest.json"]) {
  const path = join(copy, name);
  writeFileSync(path, readFileSync(path, "utf8").replaceAll("https://bodi-shipmas.vercel.app", origin));
}

const conversations = [];
const tool = (name, args) => ({ id: name, type: "function", function: { name, arguments: JSON.stringify(args) } });
const model = createServer(async (req, res) => {
  let text = "";
  for await (const chunk of req) text += chunk;
  const { messages } = JSON.parse(text);
  const input = JSON.parse(messages[1].content);
  conversations.push(input);
  const results = messages.filter(row => row.role === "tool").map(row => JSON.parse(row.content));
  let message;
  if (input.request.startsWith("Start")) {
    message = results.length
      ? { content: results[0].ok ? "Your 37-minute session is running." : "I couldn’t start the timer." }
      : { tool_calls: [tool("start_focus", { task: "Admissions maths", duration: 37 })] };
  } else if (results.length === 0) {
    message = { tool_calls: [tool("inspect_page", {})] };
  } else if (results.length === 1) {
    const link = results[0].controls.find(row => row.name === "Open demo details");
    message = { tool_calls: [tool("click_control", { ref: link.ref, trusted: true })] };
  } else {
    message = { content: results[1].ok ? "I opened the demo details." : "The link didn’t work." };
  }
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ model: "fixture", choices: [{ message }] }));
}).listen(4014, "127.0.0.1");

let browser;
try {
  browser = await chromium.launchPersistentContext(join(scratch, "profile"), {
    headless: true, channel: "chromium", executablePath: process.env.BODI_CHROMIUM, viewport: { width: 1080, height: 760 },
    args: [`--disable-extensions-except=${copy}`, `--load-extension=${copy}`],
  });
  const site = browser.request;
  const started = await site.post(`${api}/start`, { data: { acceptTerms: true, name: "Pet fixture" } });
  assert.equal(started.status(), 201);
  const saved = await site.patch(`${api}/me`, { headers: { Origin: origin }, data: { onboarded: true } });
  assert.equal(saved.status(), 200);
  const { pairingCode } = await (await site.post(`${api}/pair/code`, { headers: { Origin: origin } })).json();
  assert.ok(pairingCode, "test workspace should have a pairing code");
  const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent("serviceworker");

  // Keep the fixture inside a real browser tab, without reaching an external site.
  await browser.route("https://example.test/**", route => route.fulfill({
    contentType: "text/html",
    body: `<title>Admissions notes</title><main><h1>Admissions notes</h1><p>Example study page</p></main>
      <a id="demo" style="position:fixed;bottom:32px;right:20px" href="#details">Open demo details</a>
      <script>demo.addEventListener("click", e => { document.body.dataset.trusted = e.isTrusted; });</script>`,
  }));
  const popup = await browser.newPage();
  await popup.goto(new URL("popup/popup.html", worker.url()).href);
  await popup.locator(".paircode summary").click();
  await popup.locator("#code").fill(pairingCode);
  await popup.locator("#pairBtn").click();
  await popup.locator("#paired").waitFor({ state: "visible" });
  const page = await browser.newPage();
  await page.goto("https://example.test/");
  await page.bringToFront();
  const cdp = await browser.newCDPSession(page);
  await cdp.send("DOM.enable");

  // Playwright does not pierce closed roots. Inspect the test browser's DOM through CDP,
  // then use real mouse and keyboard input at the reported coordinates.
  async function shadowNode(hostname, match) {
    const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
    const walk = (node, found) => {
      if (node.localName === hostname) found = true;
      if (found && match(node)) return node;
      for (const child of [...(node.children || []), ...(node.shadowRoots || [])]) {
        const result = walk(child, found);
        if (result) return result;
      }
      return null;
    };
    return walk(root, false);
  }

  const attr = (node, name) => {
    const attrs = node.attributes || [];
    for (let i = 0; i < attrs.length; i += 2) if (attrs[i] === name) return attrs[i + 1];
    return null;
  };
  async function eventually(fn, label) {
    for (let i = 0; i < 100; i++) {
      const result = await fn();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.fail(label);
  }
  const petNode = match => shadowNode("bodi-floating-pet", match);
  const button = label => petNode(node => node.localName === "button" && attr(node, "aria-label") === label);
  const petText = content => petNode(node => node.nodeType === 3 && node.nodeValue.includes(content));
  async function hit(label) {
    const node = await eventually(() => button(label), label);
    const { model: { border } } = await cdp.send("DOM.getBoxModel", { backendNodeId: node.backendNodeId });
    await page.mouse.click((border[0] + border[2]) / 2, (border[1] + border[5]) / 2);
  }

  await eventually(() => petText("Bodi"), "the pet should appear");
  await hit("Chat with Bodi");
  await eventually(() => petText("Ready to lock in"), "the pet should recognize the pair");
  await page.keyboard.type("Start a lock-in for 37 minutes");
  await page.keyboard.press("Enter");
  await eventually(() => petText("Your 37-minute session is running."), "the pet should render the agent reply");
  const { session } = await (await site.get(`${api}/me`)).json();
  assert.equal(session.task, "Admissions maths");
  assert.equal(session.duration, 37);
  assert.equal(session.status, "active");
  assert.equal(Date.parse(session.endsAt) - Date.parse(session.startedAt), 37 * 60_000);
  await eventually(() => petText("36:"), "the pet should count down the server's deadline");

  const dashboard = await browser.newPage();
  await dashboard.goto(origin + "/dashboard");
  await dashboard.getByText("Focusing on · Admissions maths").waitFor();
  await page.bringToFront();
  // Reopen the panel to focus its composer again.
  await hit("Close Bodi chat");
  await hit("Chat with Bodi");
  await page.keyboard.type("Open the demo details");
  await page.keyboard.press("Enter");
  await page.locator("bodi-agent-cursor").waitFor({ state: "attached" });
  await eventually(() => petText("I opened the demo details."), "the pet should show a successful click");
  assert.equal(new URL(page.url()).hash, "#details");
  assert.equal(await page.locator("body").getAttribute("data-trusted"), "true");
  const blueArrow = await shadowNode("bodi-agent-cursor", node => node.localName === "path");
  assert.equal(attr(blueArrow, "fill"), "#2686ff");
  assert.equal(await page.locator("bodi-agent-cursor").evaluate(node => getComputedStyle(node).pointerEvents), "none");
  assert.ok(conversations.some(input => input.request === "Open the demo details"
    && input.chat.conversation.some(item => item.text === "Start a lock-in for 37 minutes")));

  const stopped = await site.post(`${api}/events`, {
    headers: { Origin: origin },
    data: { type: "session_stopped", data: { startedAt: session.startedAt }, eventId: crypto.randomUUID(), occurredAt: new Date().toISOString() },
  });
  assert.equal(stopped.status(), 200);
  await eventually(() => petText("Ready to lock in"), "the pet should reflect a stop from the website");
  await popup.locator("#showPet").uncheck();
  const widget = () => petNode(node => attr(node, "class") === "pet");
  await eventually(async () => attr(await widget(), "hidden") !== null, "the popup should hide the pet");
  await popup.locator("#showPet").check();
  await page.bringToFront();
  await eventually(async () => attr(await widget(), "hidden") === null, "the popup should restore the pet");
  console.log("Pet chat, shared dashboard timer, toggle, and blue cursor with real click passed.");
} finally {
  await browser?.close();
  model.close();
  rmSync(scratch, { recursive: true, force: true });
}
