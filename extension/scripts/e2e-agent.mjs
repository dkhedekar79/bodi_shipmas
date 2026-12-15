// End-to-end check of the Bodi agent: a local `next dev` of web/ (BODI_API) whose Nebius base URL
// points at the scripted fake model below, a real Chromium with the extension, and fake websites.
// Covers the Focus Studio ask box and a web control-box request (agent_task command), including the
// confirmation window for closing tabs.
//   cd web && NEBIUS_API_KEY=x NEBIUS_MODEL_ID=fake NEBIUS_BASE_URL=http://127.0.0.1:4010/v1 npx next dev -p 3000
//   cd extension && BODI_API=http://localhost:3000/api node scripts/e2e-agent.mjs
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, cpSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
const { chromium } = createRequire(import.meta.url)("playwright");
const API = process.env.BODI_API || "http://localhost:3000/api";
const origin = new URL(API).origin;
const copy = mkdtempSync(join(tmpdir(), "bodi-ext-"));
cpSync(join(dirname(fileURLToPath(import.meta.url)), ".."), copy, { recursive: true, filter: (p) => !p.includes("node_modules") && !p.includes("/dist") });
const sub = (f, a, b) => writeFileSync(join(copy, f), readFileSync(join(copy, f), "utf8").replaceAll(a, b));
sub("lib/api.js", "https://bodi-shipmas.vercel.app/api", API);
sub("manifest.json", "https://bodi-shipmas.vercel.app", origin);

// ---- fake Nebius: decides from the conversation so far ----
const requests = [];
const tc = (id, name, args) => ({ id, type: "function", function: { name, arguments: JSON.stringify(args) } });
createServer(async (req, res) => {
  let body = ""; for await (const c of req) body += c;
  const j = JSON.parse(body); requests.push(j);
  const msgs = j.messages, goal = JSON.parse(msgs[1].content).request, tools = msgs.filter((m) => m.role === "tool");
  let message;
  if (/close youtube/i.test(goal)) {
    if (!tools.length) message = { content: null, tool_calls: [tc("t1", "list_tabs", {})] };
    else if (tools.length === 1) {
      const tabs = JSON.parse(tools[0].content).tabs;
      const yt = tabs.filter((t) => t.host === "youtube.com").map((t) => t.id);
      const study = tabs.filter((t) => /wikipedia|example/.test(t.host)).map((t) => t.id);
      message = { content: null, tool_calls: [tc("t2", "close_tabs", { tabIds: yt }), tc("t3", "group_tabs", { tabIds: study, title: "History", color: "green" }), tc("t4", "block_site", { domain: "youtube.com" })] };
    } else message = { content: "Closed YouTube, grouped your history tabs and blocked YouTube." };
  } else {
    if (!tools.length) message = { content: null, tool_calls: [tc("w1", "new_document", { kind: "sheet" }), tc("w2", "set_reminder", { minutes: 30, message: "Stretch" }), tc("w3", "open_url", { url: "javascript:alert(1)" })] };
    else message = { content: "Opened a new Google Sheet and set a 30 minute stretch reminder." };
  }
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ model: "fake-glm", usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 }, choices: [{ message }] }));
}).listen(4010);

const s = await (await fetch(`${API}/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ task: "History essay", duration: 25 }) })).json();
if (!s.pairingCode) throw new Error("session create failed: " + JSON.stringify(s));
const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "bodi-agent-")), {
  headless: true, channel: "chromium",
  args: [`--disable-extensions-except=${copy}`, `--load-extension=${copy}`, "--no-sandbox", "--disable-dev-shm-usage"],
});
// Fake the open web so tabs have real titles without network.
await ctx.route("**/*", (route) => {
  const u = new URL(route.request().url());
  if (/^(localhost|127\.0\.0\.1)$/.test(u.hostname) || !/^https?:$/.test(u.protocol)) return route.continue();
  route.fulfill({ contentType: "text/html", body: `<title>${u.hostname}${u.pathname} fake</title><h1>${u.hostname}</h1>` });
});
let [sw] = ctx.serviceWorkers(); sw ??= await ctx.waitForEvent("serviceworker");
const id = new URL(sw.url()).host;
for (const u of ["https://www.youtube.com/watch?v=1", "https://www.youtube.com/shorts/2", "https://en.wikipedia.org/wiki/Battle_of_Hastings", "https://example.com/notes"]) await (await ctx.newPage()).goto(u);
const popup = await ctx.newPage();
await popup.goto(`chrome-extension://${id}/popup/popup.html`);
await popup.click(".paircode summary");
await popup.fill("#code", s.pairingCode);
await popup.click("#pairBtn");
await popup.waitForSelector("#paired:not([hidden])", { timeout: 15000 });
const [studio] = await Promise.all([
  ctx.waitForEvent("page"),
  popup.getByRole("button", { name: "Focus Studio", exact: true }).click({ noWaitAfter: true }),
]);

// Exercise the compact approval with real keyboard input on the Bodi tab.
await studio.fill("#ask", "close youtube and group my history tabs");
const confirmation = await ctx.newPage();
await confirmation.goto(origin + "/privacy");
await confirmation.bringToFront();
await studio.evaluate(() => document.getElementById("askBtn").click());
await confirmation.waitForFunction(() => document.activeElement?.hasAttribute("data-bodi-approval"));
await confirmation.keyboard.press("Tab");
await confirmation.keyboard.press("Enter");
await studio.waitForFunction(() => !document.getElementById("askBtn").disabled, null, { timeout: 60000 });
console.log("Studio reply:", await studio.innerText("#resultReply"), "|", await studio.innerText("#resultMeta"));
console.log("Studio steps:", (await studio.innerText("#resultSteps")).replace(/\n/g, " | "));
const tabs = await sw.evaluate(async () => (await chrome.tabs.query({})).map((t) => `${new URL(t.url).hostname}${t.groupId > -1 ? "[grouped]" : ""}`));
console.log("tabs now:", tabs.join(", "));
console.log("block list:", JSON.stringify(await sw.evaluate(async () => (await chrome.storage.local.get("alwaysBlock")).alwaysBlock)));

// 2) web control box → agent_task command → extension poll
const q = await (await fetch(`${API}/commands`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${s.token}` }, body: JSON.stringify({ type: "agent_task", payload: { text: "make me a spreadsheet and remind me to stretch in 30" } }) })).json();
console.log("queued:", JSON.stringify(q));
await studio.evaluate(() => chrome.runtime.sendMessage({ type: "refresh" }));
const feed = await (await fetch(`${API}/session`, { headers: { authorization: `Bearer ${s.token}` } })).json();
console.log("feed:", feed.events.slice(0, 5).map((e) => `${e.type}${e.data?.reply ? `: ${e.data.reply}` : ""}${e.data?.status ? `(${e.data.status})` : ""}`).join(" || "));
console.log("alarms:", (await sw.evaluate(async () => (await chrome.alarms.getAll()).map((a) => a.name))).join(", "));
const injected = requests.at(-1).messages.filter((m) => m.role === "tool").map((m) => m.content);
console.log("model saw rejected call:", injected.find((c) => c.includes("web address")) || "none");
console.log("model requests:", requests.length, "tools offered:", requests[0].tools.length);
await ctx.close();
process.exit(0);
