// Run with Playwright installed and a local Next dev server configured as in web/README.md.
// All provider traffic stays on loopback. The browser uses a disposable profile and fake websites.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { setTimeout as wait } from "node:timers/promises";

const { chromium } = createRequire(import.meta.url)("playwright");
const origin = "http://127.0.0.1:3048";
const line = "+15550101234", chat = randomUUID();
const replies = [], prompts = [];
const action = (name, args) => ({ tool_calls: [{ id: randomUUID(), type: "function", function: { name, arguments: JSON.stringify(args) } }] });
const mock = createServer(async (req, res) => {
  if (req.url === "/notes") return res.end("<title>Test notes</title>");
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  res.setHeader("content-type", "application/json");
  if (req.url === "/v3/chats/" + chat + "/messages") {
    replies.push(body.message.parts[0].value);
    return res.end("{}");
  }
  if (req.url !== "/v1/chat/completions") { res.writeHead(404); return res.end("{}"); }
  const input = JSON.parse(body.messages[1].content);
  prompts.push(input);
  const results = body.messages.filter(m => m.role === "tool").map(m => JSON.parse(m.content));
  let message;
  if (input.request === "Open my notes") {
    message = results.length ? { content: results[0].summary } : action("open_url", { url: "http://127.0.0.1:4048/notes" });
  } else if (!results.length) {
    message = action("list_tabs", {});
  } else if (results.length === 1) {
    const tab = results[0].tabs.find(t => t.url === "http://127.0.0.1:4048/notes");
    message = tab ? action("pin_tabs", { tabIds: [tab.id] }) : { content: "Tab missing." };
  } else message = { content: results[1].summary };
  res.end(JSON.stringify({ choices: [{ message }] }));
});
async function post(path, data, headers = {}) {
  const response = await fetch(origin + "/api/" + path, {
    method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(data),
  });
  assert.equal(response.status < 300, true, path + " returned " + response.status);
  return response.json();
}
function text(value) {
  const id = randomUUID(), stamp = String(Math.floor(Date.now() / 1000));
  const event = {
    api_version: "v3", webhook_version: "2026-02-03", event_type: "message.received", event_id: id,
    data: { id: randomUUID(), direction: "inbound", chat: { id: chat, is_group: false, owner_handle: { handle: line } },
      sender_handle: { handle: "+447700900123" }, parts: [{ type: "text", value }] },
  };
  const signature = createHmac("sha256", Buffer.alloc(32, 1)).update([id, stamp, JSON.stringify(event)].join(".")).digest("base64");
  return post("webhooks/linq", event, { "webhook-id": id, "webhook-timestamp": stamp, "webhook-signature": "v1," + signature });
}

const dir = mkdtempSync(join(tmpdir(), "bodi-text-"));
const ext = join(dir, "extension");
let ctx;
try {
  await new Promise(resolve => mock.listen(4048, "127.0.0.1", resolve));
  cpSync(join(dirname(fileURLToPath(import.meta.url)), ".."), ext, { recursive: true, filter: p => !/\/(node_modules|dist)$/.test(p) });
  for (const f of ["manifest.json", "lib/api.js"]) {
    const path = join(ext, f);
    writeFileSync(path, readFileSync(path, "utf8").replaceAll("https://bodi-shipmas.vercel.app", origin));
  }
  const s = await post("session", { task: "History essay", duration: 25 });
  ctx = await chromium.launchPersistentContext(join(dir, "profile"), {
    headless: true, channel: "chromium", executablePath: process.env.CHROMIUM_PATH,
    args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
  });
  await ctx.route("https://**/*", route => route.fulfill({ contentType: "text/html", body: "<title>Test document</title>" }));
  const worker = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent("serviceworker");
  const page = await ctx.newPage();
  await page.goto(new URL("/popup/popup.html", worker.url()).href);
  const paired = await page.evaluate(code => chrome.runtime.sendMessage({ type: "pair", code }), s.pairingCode);
  assert.ok(paired.ok);
  await page.getByRole("button", { name: "Connect phone", exact: true }).click();
  const [whatsApp] = await Promise.all([
    ctx.waitForEvent("page"),
    page.getByRole("button", { name: "WhatsApp", exact: true }).click(),
  ]);
  await whatsApp.getByRole("heading", { name: "Connect with WhatsApp" }).waitFor();
  await whatsApp.locator("canvas[title='Open Bodi phone setup']").waitFor();
  const mobileUrl = new URL(whatsApp.url());
  assert.equal(mobileUrl.searchParams.get("channel"), "whatsapp");
  assert.ok(mobileUrl.hash);
  mobileUrl.searchParams.delete("scan");
  const mobile = await ctx.newPage();
  await mobile.goto(mobileUrl.href);
  const whatsAppLink = mobile.getByRole("link", { name: "Open WhatsApp" });
  await whatsAppLink.waitFor();
  const destination = new URL(await whatsAppLink.getAttribute("href"));
  assert.equal(destination.origin + destination.pathname, "https://wa.me/15550101235");
  assert.equal(destination.searchParams.get("text"), "CONNECT " + mobileUrl.hash.slice(1));
  assert.equal(await mobile.getByRole("link", { name: "Open Apple Messages" }).count(), 0);
  await mobile.close();
  await whatsApp.close();

  const studio = await ctx.newPage();
  await studio.goto(new URL("/studio/studio.html", worker.url()).href);
  await studio.getByRole("button", { name: "Connect", exact: true }).click();
  const [messages] = await Promise.all([
    ctx.waitForEvent("page"),
    studio.getByRole("button", { name: "iMessage", exact: true }).click(),
  ]);
  await messages.getByRole("heading", { name: "Connect with iMessage" }).waitFor();
  const messagesUrl = new URL(messages.url());
  assert.equal(messagesUrl.searchParams.get("channel"), "messages");
  assert.equal(await messages.getByRole("link", { name: "Open Apple Messages" }).getAttribute("href"), "sms:" + line);
  assert.equal(await messages.getByRole("link", { name: "Open WhatsApp" }).count(), 0);
  assert.equal((await text("CONNECT " + messagesUrl.hash.slice(1))).connected, true);
  assert.equal(replies.length, 1);
  for (const [request, expected] of [["Open my notes", "Opened 127.0.0.1."], ["Pin it", "Pinned 1 tab."]]) {
    const started = Date.now(), count = replies.length;
    await text(request);
    while (replies.length === count && Date.now() - started < 12000) await wait(50);
    assert.deepEqual(replies.slice(count), [expected]);
    console.log(request, "→", expected, Date.now() - started, "ms");
  }
  assert.equal(prompts.length, 5);
  assert.ok(prompts.slice(2).every(p => p.chat.conversation.some(m => m.text === "Opened 127.0.0.1.")));
  const docs = await worker.evaluate(async () => (await chrome.tabs.query({})).filter(t => t.url.startsWith("http://127.0.0.1:4048/notes")).map(t => t.pinned));
  assert.deepEqual(docs, [true]);
  await studio.evaluate(() => chrome.runtime.sendMessage({ type: "refresh" }));
  await studio.getByText(/Connected via iMessage/).waitFor();
  await studio.getByRole("button", { name: "Manage", exact: true }).click();
  await studio.getByRole("button", { name: "Disconnect phone" }).click();
  await studio.getByText("Not connected. Get check-in texts on your phone.").waitFor();
  await studio.getByRole("button", { name: "WhatsApp", exact: true }).waitFor();
  console.log("Both extension entry points preserve their channel choice. A paired browser can disconnect its phone.");
  console.log("One real pinned tab, no manual refresh, one result per text.");
} finally {
  await ctx?.close();
  mock.close();
  rmSync(dir, { recursive: true, force: true });
}
