// End-to-end check of Bodi's page tools (lib/tools.js + content/browser.js + lib/cdp.js) in real Chromium.
// No backend or model: it calls the tools directly from an extension page against local fixture sites.
// Run: node scripts/e2e-browse.mjs   (needs Playwright; uses a throwaway profile)
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 4061, origin = `http://127.0.0.1:${PORT}`;

const video = (i) => `<div class="v"><a href="/watch?v=${i}"><img alt=""></a><a href="/watch?v=${i}" id="t${i}">${i === 35 ? "Osmosis explained: AQA GCSE Biology" : `Unrelated clip number ${i}`}</a></div>`;
const pages = {
  "/feed": `<title>Feed</title><style>.v{height:120px}</style><h1>Videos</h1><div id="list">${Array.from({ length: 20 }, (_, i) => video(i)).join("")}</div>
    <script>let n=20;const row=i=>"<div class='v'><a href='/watch?v="+i+"'><img alt=''></a><a href='/watch?v="+i+"'>"+(i===35?"Osmosis explained: AQA GCSE Biology":"Unrelated clip number "+i)+"</a></div>";
    addEventListener("scroll",()=>{if(innerHeight+scrollY>=document.body.scrollHeight-200&&n<60)setTimeout(()=>{for(let k=0;k<20&&n<60;k++)document.getElementById("list").insertAdjacentHTML("beforeend",row(n++))},300)});</script>`,
  "/search": `<title>Search</title><form action="/results"><input name="q" placeholder="Search videos" aria-label="Search"><button>Go</button></form>`,
  "/app": `<title>Notes app</title><style>html,body{margin:0;height:100%;overflow:hidden}#pane{height:100vh;overflow-y:auto}.row{height:80px;border-bottom:1px solid #ccc}</style>
    <div id="pane"><h2>My notes</h2>${Array.from({ length: 40 }, (_, i) => `<div class="row" role="row" tabindex="0" aria-label="${i === 33 ? "Chemistry revision notes" : `Note ${i}`}" data-i="${i}">${i === 33 ? "Chemistry revision notes" : `Note ${i}`}</div>`).join("")}</div>
    <script>document.addEventListener("dblclick",e=>{const r=e.target.closest(".row");if(r&&r.dataset.i==="33"){document.body.style.overflow="auto";document.body.innerHTML="<main><h1>Chemistry revision notes</h1><p>"+"Filler text about atoms. ".repeat(200)+"</p><p>Le Chatelier's principle says a system at equilibrium shifts to oppose a change.</p></main>";}});</script>`,
  "/editor": `<title>Editor</title><h1>Doc</h1><div contenteditable="true" aria-label="Document body" style="min-height:200px;border:1px solid"></div>
    <label>Size <select id="s"><option>Small</option><option>Medium</option><option>Large</option></select></label>
    <label>Password <input type="password" name="password"></label>
    <p id="k">not paused</p><script>addEventListener("keydown",e=>{if(e.key==="k"&&e.isTrusted)document.getElementById("k").textContent="paused by real key"});</script>`,
};
const server = createServer((req, res) => {
  const u = new URL(req.url, origin);
  res.setHeader("content-type", "text/html");
  if (u.pathname === "/results") return res.end(`<title>Results for ${u.searchParams.get("q")}</title><h1>Results: ${u.searchParams.get("q")}</h1>`);
  if (u.pathname === "/watch") return res.end(`<title>Watching ${u.searchParams.get("v")}</title><h1>Video ${u.searchParams.get("v")}</h1>`);
  res.end(pages[u.pathname] ?? "<title>404</title>");
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

const profile = mkdtempSync(join(tmpdir(), "bodi-browse-"));
const ctx = await chromium.launchPersistentContext(profile, {
  headless: true, channel: "chromium", args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`],
});
let failures = 0;
try {
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent("serviceworker");
  const extId = new URL(sw.url()).host;
  const page = await ctx.newPage();
  await page.goto(`chrome-extension://${extId}/options/options.html`);
  await page.evaluate(async () => {
    const { makeTools } = await import("/lib/tools.js");
    window.tools = makeTools({ confirm: async () => true, notify() {}, postEvent: async () => ({ ok: true }), refreshSession() {}, pairing: async () => null, savePairing() {} });
  });
  const call = (name, args) => page.evaluate(([n, a]) => window.tools[n](a), [name, args]);
  const step = async (label, fn) => {
    try { await fn(); console.log("ok  ", label); }
    catch (e) { failures++; console.log("FAIL", label, "\n     ", e.message.split("\n").slice(0, 6).join("\n      ")); }
  };

  // 1. Infinite feed: the target is not on the first screen; scroll until it loads, then open it.
  const feed = await call("open_url", { url: `${origin}/feed`, background: true });
  await step("feed: target not in first load", async () => {
    const r = await call("inspect_page", { tabId: feed.tabId, query: "osmosis" });
    assert.equal(r.ok, true); assert.equal(r.controls.length, 0);
  });
  await step("feed: thumbnail + title links deduped", async () => {
    const r = await call("inspect_page", { tabId: feed.tabId, query: "clip number 3" });
    assert.equal(r.controls.filter((c) => c.href?.endsWith("v=3")).length, 1);
    assert.ok(r.controls[0].ref.match(/^e\d+$/));
  });
  let target;
  await step("feed: scroll to bottom loads more", async () => {
    for (let i = 0; i < 4 && !target; i++) {
      const s = await call("scroll_page", { tabId: feed.tabId, to: "bottom" });
      assert.equal(s.ok, true);
      const r = await call("inspect_page", { tabId: feed.tabId, query: "osmosis" });
      target = r.controls[0];
    }
    assert.ok(target, "osmosis video should appear after scrolling");
    assert.match(target.href, /watch\?v=35$/);
  });
  await step("feed: click opens the video", async () => {
    const c = await call("click_control", { tabId: feed.tabId, ref: target.ref });
    assert.equal(c.ok, true, JSON.stringify(c)); assert.equal(c.navigated, true); assert.match(c.tab.title, /Watching 35/);
  });
  await step("feed: back", async () => {
    const b = await call("navigate_tab", { tabId: feed.tabId, action: "back" });
    assert.equal(b.ok, true); assert.match(b.tab.title, /Feed/);
  });

  // 2. Search box: type and submit.
  const search = await call("open_url", { url: `${origin}/search`, background: true });
  await step("search: type + Enter submits", async () => {
    const r = await call("inspect_page", { tabId: search.tabId });
    const box = r.controls.find((c) => c.kind === "input");
    assert.ok(box, JSON.stringify(r.controls));
    const t = await call("type_text", { tabId: search.tabId, ref: box.ref, text: "photosynthesis", submit: true });
    assert.equal(t.ok, true, JSON.stringify(t)); assert.match(t.tab.title, /Results for photosynthesis/);
  });

  // 3. App with an inner scroll pane; notes open on double-click; read and find text.
  const app = await call("open_url", { url: `${origin}/app`, background: true });
  await step("app: scrolls the inner pane", async () => {
    const s = await call("scroll_page", { tabId: app.tabId, amount: 2 });
    assert.equal(s.ok, true); assert.equal(s.position.pane, true); assert.ok(s.moved > 0, JSON.stringify(s));
    assert.ok(s.visibleText.includes("Note"), s.visibleText);
  });
  await step("app: double-click opens a note; find text", async () => {
    const r = await call("inspect_page", { tabId: app.tabId, query: "chemistry" });
    assert.equal(r.controls.length, 1, JSON.stringify(r.controls));
    const c = await call("click_control", { tabId: app.tabId, ref: r.controls[0].ref, double: true });
    assert.equal(c.ok, true, JSON.stringify(c));
    const f = await call("get_page_text", { tabId: app.tabId, find: "Le Chatelier" });
    assert.equal(f.matches, 1, JSON.stringify(f)); assert.equal(f.scrolledToFirst, true);
    const t = await call("get_page_text", { tabId: app.tabId });
    assert.ok(t.length > 4000 && t.nextOffset, "long text pages through");
  });

  // 4. Editor, dropdown, password refusal, trusted keys.
  const ed = await call("open_url", { url: `${origin}/editor`, background: true });
  await step("editor: types into contenteditable", async () => {
    const r = await call("inspect_page", { tabId: ed.tabId });
    const body = r.controls.find((c) => c.kind === "editor");
    const t = await call("type_text", { tabId: ed.tabId, ref: body.ref, text: "Hello from Bodi\nSecond line" });
    assert.equal(t.ok, true, JSON.stringify(t));
    const text = await call("get_page_text", { tabId: ed.tabId });
    assert.match(text.text, /Hello from Bodi/); assert.match(text.text, /Second line/);
  });
  await step("editor: select option", async () => {
    const r = await call("inspect_page", { tabId: ed.tabId });
    const sel = r.controls.find((c) => c.kind === "select");
    assert.deepEqual(sel.options, ["Small", "Medium", "Large"]);
    const s = await call("select_option", { tabId: ed.tabId, ref: sel.ref, option: "large" });
    assert.equal(s.ok, true, JSON.stringify(s));
    const again = await call("inspect_page", { tabId: ed.tabId });
    assert.equal(again.controls.find((c) => c.kind === "select").value, "Large");
  });
  await step("editor: refuses password fields and hides their value", async () => {
    const r = await call("inspect_page", { tabId: ed.tabId });
    const pw = r.controls.find((c) => c.kind === "input:password");
    assert.equal(pw.sensitive, true); assert.equal(pw.value, undefined);
    const t = await call("type_text", { tabId: ed.tabId, ref: pw.ref, text: "hunter2" });
    assert.equal(t.ok, false);
  });
  await step("editor: real key press reaches isTrusted listeners", async () => {
    await call("focus_tab", { tabId: ed.tabId });
    const k = await call("press_key", { tabId: ed.tabId, key: "Escape" });
    assert.equal(k.ok, true);
    const p = await call("press_key", { tabId: ed.tabId, key: "k" });
    assert.equal(p.ok, true, JSON.stringify(p));
    const t = await call("get_page_text", { tabId: ed.tabId, find: "paused by real key" });
    assert.equal(t.matches, 1, "CDP key press should be trusted");
  });
  await step("stale ref is reported, not misclicked", async () => {
    const c = await call("click_control", { tabId: ed.tabId, ref: "e999999" });
    assert.equal(c.ok, false);
  });
} finally {
  await ctx.close();
  server.close();
  rmSync(profile, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} failed` : "\nall page tools passed");
process.exit(failures ? 1 : 0);
