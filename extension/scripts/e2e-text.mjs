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
const videoRequest = "Find an AQA GCSE Biology video about osmosis on YouTube and leave it open in the background";
const videoTitle = "AQA GCSE Biology: Osmosis";
const videoOrigin = "http://videos.localhost:4048";
const videoUrl = videoOrigin + "/watch?v=fixture";
const action = (name, args) => ({ tool_calls: [{ id: randomUUID(), type: "function", function: { name, arguments: JSON.stringify(args) } }] });
const mock = createServer(async (req, res) => {
  if (req.url === "/notes") return res.end(`<title>Test notes</title><h1>Test notes</h1>
    <details><summary>Outline</summary><p>Research plan</p></details>
    <button type="button" onclick="document.querySelector('h1').textContent='Draft ready'">Prepare draft</button>`);
  if (req.url.startsWith("/results?")) {
    assert.equal(new URL(req.url, videoOrigin).searchParams.get("search_query"), "AQA GCSE Biology osmosis");
    const otherLinks = Array.from({ length: 30 }, (_, i) => `<p><a href="/resource/${i}">Unrelated result ${i}</a></p>`).join("");
    return res.end(`<title>Video search</title><h1>Results</h1>${otherLinks}
      <a href="https://example.org/video">AQA osmosis</a>
      <a href="/watch?v=edexcel">Edexcel GCSE Biology: Osmosis</a>
      <a href="${videoUrl}">${videoTitle}</a>`);
  }
  if (req.url === "/watch?v=fixture") return res.end(`<title>${videoTitle}</title><h1>${videoTitle}</h1>`);
  const messagesPath = "/v3/chats/" + chat + "/messages";
  if (req.url === "/v3/chats/" + chat + "/typing") return res.writeHead(204).end();
  if (req.url !== messagesPath && req.url !== "/v1/chat/completions") return res.writeHead(404).end();
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  res.setHeader("content-type", "application/json");
  if (req.url === messagesPath) {
    replies.push(body.message.parts[0].value);
    return res.end("{}");
  }
  const input = JSON.parse(body.messages[1].content);
  prompts.push(input);
  const results = body.messages.filter(m => m.role === "tool").map(m => JSON.parse(m.content));
  let message;
  if (input.request === "Open my notes") {
    message = results.length ? { content: results[0].summary } : action("open_url", { url: "http://127.0.0.1:4048/notes" });
  } else if (input.request === "Prepare my notes in the background") {
    const [opened, inspected, disclosed, refreshed, clicked, verified] = results;
    const tabId = opened?.tabId;
    if (!opened) message = action("open_url", { url: "http://127.0.0.1:4048/notes", background: true });
    else if (!inspected) message = action("inspect_page", { tabId });
    else if (!disclosed) message = action("click_control", { tabId, ref: inspected.controls.find(c => c.name === "Outline").ref });
    else if (!refreshed) message = action("inspect_page", { tabId });
    else if (!clicked) message = action("click_control", { tabId, ref: refreshed.controls.find(c => c.name === "Prepare draft").ref });
    else if (!verified) message = action("inspect_page", { tabId });
    else message = { content: verified.headings.includes("Draft ready") ? "Draft ready." : "Draft missing." };
  } else if (input.request === videoRequest) {
    const [search, inspected, clicked, verified] = results;
    if (!search) {
      message = action("web_search", { site: "youtube", query: "AQA GCSE Biology osmosis", background: true });
    } else if (!inspected) {
      message = action("inspect_page", { tabId: search.tabId, query: "AQA osmosis", linkHost: "videos.localhost" });
    } else if (!clicked) {
      const [match] = inspected.controls || [];
      message = inspected.controls?.length === 1 && match.name === videoTitle && match.href === videoUrl
        ? action("click_control", { tabId: search.tabId, ref: match.ref })
        : { content: "Could not identify the requested video." };
    } else if (!verified) {
      message = action("inspect_page", { tabId: search.tabId });
    } else {
      message = { content: verified.headings.includes(videoTitle) ? "The osmosis video is ready." : "Could not verify the video." };
    }
  } else if (input.request === "Close the video tab") {
    const [listed, closed] = results;
    if (!listed) message = action("list_tabs", {});
    else if (!closed) {
      const tab = listed.tabs.find(t => t.url === videoOrigin + "/watch");
      message = tab ? action("close_tabs", { tabIds: [tab.id] }) : { content: "Video tab missing." };
    } else message = { content: closed.summary || closed.error };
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
  const chromeTools = join(ext, "lib/tools.js");
  writeFileSync(chromeTools, readFileSync(chromeTools, "utf8").replace("https://www.youtube.com/results", videoOrigin + "/results"));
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
  const [studio] = await Promise.all([
    ctx.waitForEvent("page"),
    page.getByRole("button", { name: "Focus Studio", exact: true }).click({ noWaitAfter: true }),
  ]);
  await studio.getByRole("button", { name: "Connect", exact: true }).click();
  const [whatsApp] = await Promise.all([
    ctx.waitForEvent("page"),
    studio.getByRole("button", { name: "WhatsApp", exact: true }).click(),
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

  await studio.getByRole("button", { name: "Connect", exact: true, expanded: false }).click();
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
  const count = replies.length;
  const activeTab = () => worker.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id);
  const activeBefore = await activeTab();
  await text("Prepare my notes in the background");
  const deadline = Date.now() + 15000;
  while (replies.length === count && Date.now() < deadline) await wait(50);
  assert.deepEqual(replies.slice(count), ["Draft ready."]);
  const notes = ctx.pages().filter(p => p.url() === "http://127.0.0.1:4048/notes").at(-1);
  assert.ok(notes);
  assert.ok(await notes.locator("details").evaluate(el => el.open));
  await notes.getByRole("heading", { name: "Draft ready" }).waitFor();
  assert.equal(await activeTab(), activeBefore);
  console.log("Linq fixture clicked a page button in a background tab without confirmation.");
  const videoReplyCount = replies.length;
  await text(videoRequest);
  const videoDeadline = Date.now() + 15000;
  while (replies.length === videoReplyCount && Date.now() < videoDeadline) await wait(50);
  assert.deepEqual(replies.slice(videoReplyCount), ["The osmosis video is ready."]);
  const video = ctx.pages().find(p => p.url() === videoUrl);
  assert.ok(video);
  await video.getByRole("heading", { name: videoTitle }).waitFor();
  assert.equal(await activeTab(), activeBefore);
  console.log("Linq fixture found a matching link beyond the first page controls, opened it, and verified the destination in the background.");
  const closeReplyCount = replies.length;
  await messages.bringToFront();
  await text("Close the video tab");
  await messages.waitForFunction(() => document.activeElement?.hasAttribute("data-bodi-approval"));
  assert.equal(video.isClosed(), false);
  assert.equal(replies.length, closeReplyCount);
  await messages.keyboard.press("Tab");
  await Promise.all([video.waitForEvent("close"), messages.keyboard.press("Enter")]);
  const closeDeadline = Date.now() + 15000;
  while (replies.length === closeReplyCount && Date.now() < closeDeadline) await wait(50);
  assert.deepEqual(replies.slice(closeReplyCount), ["Closed 1 tab."]);
  console.log("Linq fixture kept the video tab open until the user approved closing it.");
  await studio.evaluate(() => chrome.runtime.sendMessage({ type: "refresh" }));
  await studio.getByText(/Connected via iMessage/).waitFor();
  await studio.getByRole("button", { name: "Manage", exact: true }).click();
  await studio.getByRole("button", { name: "Disconnect phone" }).click();
  await studio.getByText("Not connected. Get check-in texts on your phone.").waitFor();
  await studio.getByRole("button", { name: "WhatsApp", exact: true }).waitFor();
  console.log("Focus Studio opened from the toolbar, preserved each channel choice and disconnected the paired phone.");
  console.log("One real pinned tab, no manual refresh, one result per text.");
} finally {
  await ctx?.close();
  mock.close();
  rmSync(dir, { recursive: true, force: true });
}
