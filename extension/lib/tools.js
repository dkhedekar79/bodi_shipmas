// Chrome actions the Bodi agent can run, one function per tool name in web/lib/agent-tools.ts.
// The backend already validated the arguments; we re-check the risky bits (URLs, ids) here because
// this is where things actually happen. Each tool returns { ok, summary?, ...data } for the model.
import { matches, domainOf } from "./context.js";
import * as cdp from "./cdp.js";
import { research, previewPage } from "./research.js";

const local = chrome.storage.local;
const get = async (k) => (await local.get(k))[k];

const webUrl = (u) => { try { const x = new URL(String(u)); return /^https?:$/.test(x.protocol) && !x.username && !x.password ? x.toString() : null; } catch { return null; } };
const hostOf = (u) => { try { return domainOf(new URL(u).hostname); } catch { return ""; } };
const ids = (v) => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n >= 0).slice(0, 30) : []);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const domain = (d) => {
  const s = domainOf(String(d || "").trim().toLowerCase().replace(/^[a-z]+:\/\//, "").split(/[/?#]/)[0]);
  return /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(s) ? s : null;
};

/** What the model sees about a tab: no query strings or fragments, nothing from extension pages. */
export function tabInfo(t) {
  let url = "";
  try { const u = new URL(t.url || t.pendingUrl || ""); url = /^https?:$/.test(u.protocol) ? `${u.origin}${u.pathname}`.slice(0, 200) : u.protocol.replace(":", "") + " page"; } catch { /* blank */ }
  return { id: t.id, title: (t.title || "").slice(0, 120), host: hostOf(t.url || t.pendingUrl || ""), url, active: !!t.active, audible: !!t.audible, muted: !!t.mutedInfo?.muted, pinned: !!t.pinned, groupId: t.groupId ?? -1, windowId: t.windowId };
}

const SEARCH = {
  google: (q) => `https://www.google.com/search?q=${q}`, youtube: (q) => `https://www.youtube.com/results?search_query=${q}`,
  scholar: (q) => `https://scholar.google.com/scholar?q=${q}`, wikipedia: (q) => `https://en.wikipedia.org/w/index.php?search=${q}`,
  maps: (q) => `https://www.google.com/maps/search/${q}`, images: (q) => `https://www.google.com/search?tbm=isch&q=${q}`,
  news: (q) => `https://news.google.com/search?q=${q}`, github: (q) => `https://github.com/search?q=${q}`,
  stackoverflow: (q) => `https://stackoverflow.com/search?q=${q}`, amazon: (q) => `https://www.amazon.com/s?k=${q}`,
};
const DOCS = {
  doc: ["https://docs.new", "Google Doc"], sheet: ["https://sheets.new", "Google Sheet"], slides: ["https://slides.new", "Google Slides presentation"],
  form: ["https://forms.new", "Google Form"], drawing: ["https://docs.google.com/drawings/create", "Google Drawing"], site: ["https://sites.new", "Google Site"],
  keep: ["https://keep.new", "Google Keep note"], event: ["https://cal.new", "Google Calendar event"], meeting: ["https://meet.new", "Google Meet call"],
  word: ["https://word.new", "Word document"], excel: ["https://excel.new", "Excel workbook"], powerpoint: ["https://powerpoint.new", "PowerPoint presentation"],
  notion: ["https://notion.new", "Notion page"], figma: ["https://figma.new", "Figma design file"], figjam: ["https://figjam.new", "FigJam board"],
  canva: ["https://www.canva.com/create/", "Canva design"], repo: ["https://repo.new", "GitHub repository"], gist: ["https://gist.new", "GitHub gist"],
  codepen: ["https://pen.new", "CodePen"], replit: ["https://replit.new", "Replit project"],
};
// Google Calendar wants local times as YYYYMMDDTHHMMSS (no zone) or YYYYMMDD for all-day events.
const calTime = (s) => s.length === 10 ? s.replace(/-/g, "") : `${s.replace(/[-:]/g, "").slice(0, 13)}00`;
function calRange(start, end) {
  if (!start) return null;
  if (start.length === 10) { const d = new Date(`${start}T00:00`); d.setDate(d.getDate() + 1); const e = end || `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; return `${calTime(start)}/${calTime(e)}`; }
  let e = end;
  if (!e) { const d = new Date(start); d.setHours(d.getHours() + 1); e = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; }
  return `${calTime(start)}/${calTime(e)}`;
}

async function currentTab() {
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return t || null;
}
async function existing(tabIds) {
  const all = await chrome.tabs.query({});
  const want = new Set(ids(tabIds));
  return all.filter((t) => want.has(t.id));
}
async function setList(key, fn) { await local.set({ [key]: fn((await get(key)) || []) }); }

// ---------- working inside web pages ----------
// The page side lives in content/browser.js. Every page tool takes an optional tabId (default: the
// tab the user is looking at), waits for the page to load, injects the script into tabs that were
// open before Bodi was installed or updated, and reports where the tab ended up after acting.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pageTab(tabId) {
  const t = tabId === undefined || tabId === null ? await currentTab() : await chrome.tabs.get(tabId).catch(() => null);
  if (!t) return { error: "That tab isn't open. Use list_tabs or get_current_tab for a current id." };
  if (t.incognito || !webUrl(t.pendingUrl || t.url)) return { error: "Bodi can't work inside this page (Chrome settings, the Web Store, extension or incognito pages)." };
  // A tab the user isn't looking at is hidden and Chrome stops drawing it. Keep it rendering while
  // Bodi works in it. If the debugger is unavailable, the page tools still work, only more slowly.
  if (!t.active) await cdp.wake(t.id).catch(() => {});
  return { tab: t };
}

async function loaded(tabId, ms = 8000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t) return null;
    if (t.status === "complete" && !t.pendingUrl) return t;
    await sleep(200);
  }
  return chrome.tabs.get(tabId).catch(() => null);
}

async function toPage(tabId, message) {
  await loaded(tabId);
  try {
    const r = await chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
    if (r !== undefined) return r;
  } catch { /* no live content script yet */ }
  try {
    await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: ["content/browser.js"] });
  } catch {
    return { ok: false, error: "Chrome won't let Bodi into this page." };
  }
  try {
    return (await chrome.tabs.sendMessage(tabId, message, { frameId: 0 })) ?? { ok: false, error: "The page didn't answer." };
  } catch {
    return { ok: false, error: "Chrome lost contact with that page. It may still be loading; try again." };
  }
}

// Keep the action cursor out of page screenshots.
async function capturePage(tabId) {
  const id = crypto.randomUUID();
  const ready = await toPage(tabId, { type: "bodi:surface", id, mode: "capture" });
  if (!ready?.ok) throw new Error("Couldn’t prepare the page for Bodi’s action.");
  try { return await cdp.screenshot(tabId); }
  finally {
    void chrome.tabs.sendMessage(tabId, { type: "bodi:surface", id }, { frameId: 0 }).catch(() => {});
  }
}

const WHEEL_SETTLE_MS = 700;
async function wheelScroll(tab, direction, amount, previous) {
  const where = await toPage(tab.id, { type: "bodi:where" });
  if (!where?.ok) return previous;
  const screens = Math.min(10, Math.max(0.25, Number(amount) || 1));
  const dy = Math.round(where.height * 0.85 * screens) * (direction === "up" ? -1 : 1);
  try { await cdp.wheel(tab.id, Math.round(where.width / 2), Math.round(where.height / 2), dy); }
  catch { return previous; }
  await sleep(WHEEL_SETTLE_MS);
  const after = await toPage(tab.id, { type: "bodi:where" });
  const now = await chrome.tabs.get(tab.id).catch(() => tab);
  if (!after?.ok) return previous;
  const moved = after.position.top - where.position.top;
  const changed = moved !== 0 || after.url !== where.url || after.visibleText !== where.visibleText;
  if (!changed) return previous;
  return { ok: true, summary: `Scrolled ${direction === "up" ? "up" : "down"} with the mouse wheel.`, moved, wheel: true,
    position: after.position, visibleText: after.visibleText, tab: tabInfo(now) };
}

/** Run an action that may navigate or open tabs, then report what changed. */
async function acting(tab, fn) {
  const opened = [];
  const onCreated = (t) => { if (t.openerTabId === tab.id) opened.push(t.id); };
  chrome.tabs.onCreated.addListener(onCreated);
  let r;
  try {
    r = await fn();
    if (r?.ok === false) return r;
    await sleep(500);
    await loaded(tab.id, 8000);
    await sleep(200);
  } finally { chrome.tabs.onCreated.removeListener(onCreated); }
  const after = await chrome.tabs.get(tab.id).catch(() => null);
  const newTabs = (await Promise.all(opened.map((id) => chrome.tabs.get(id).catch(() => null)))).filter(Boolean).map(tabInfo);
  const navigated = !!after && after.url !== tab.url;
  let summary = r?.summary || "Done.";
  if (newTabs.length) summary += ` It opened ${newTabs.length === 1 ? "a new tab" : `${newTabs.length} new tabs`}.`;
  else if (navigated) summary += ` Now on “${(after.title || hostOf(after.url)).slice(0, 70)}”.`;
  return { ...r, ok: true, summary, navigated, ...(after && { tab: tabInfo(after) }), ...(newTabs.length && { newTabs }) };
}

function pageTools() {
  return {
    async inspect_page({ tabId, query, linkHost, offset, viewportOnly }) {
      const { tab, error } = await pageTab(tabId);
      if (error) return { ok: false, error };
      // Search pages render results after load: give them a few seconds to appear.
      let page;
      for (let attempt = 0; attempt < 12; attempt++) {
        page = await toPage(tab.id, { type: "bodi:inspect", query, linkHost, offset, viewportOnly });
        if (page?.ok && (page.controls.length || !(query || linkHost))) break;
        await sleep(250);
      }
      if (!page?.ok) return page || { ok: false, error: "Chrome could not inspect that page." };
      const now = await chrome.tabs.get(tab.id).catch(() => tab);
      return { ...page, tab: tabInfo(now) };
    },

    async click_control({ tabId, ref, double, trusted }) {
      const { tab, error } = await pageTab(tabId);
      if (error) return { ok: false, error };
      return acting(tab, async () => {
        if (trusted || double) {
          const p = await toPage(tab.id, { type: "bodi:point", ref });
          if (!p?.ok) return p;
          try {
            await cdp.clickAt(tab.id, p.x, p.y, double ? 2 : 1);
            return { ok: true, summary: `${double ? "Double-clicked" : "Clicked"} it.` };
          } catch { /* fall back to a page click */ }
        }
        return toPage(tab.id, { type: "bodi:click", ref, double });
      });
    },

    async type_text({ tabId, ref, text, clear, submit }) {
      const { tab, error } = await pageTab(tabId);
      if (error) return { ok: false, error };
      const value = String(text ?? "");
      let field = null, plain = false;
      if (ref) {
        const f = await toPage(tab.id, { type: "bodi:focus-field", ref, clear });
        if (!f?.ok) return f;
        field = f.ref; plain = f.plain;
      }
      let typed = false;
      if (plain && !value.includes("\n")) typed = !!(await toPage(tab.id, { type: "bodi:insert", ref: field, text: value, clear }))?.ok;
      if (!typed && value) {
        try { await cdp.insertText(tab.id, value); typed = true; }
        catch {
          const r = await toPage(tab.id, { type: "bodi:insert", ref: field, text: value, clear });
          if (!r?.ok) return { ok: false, error: r?.error || "Couldn't type there. Inspect the page and pick the text field." };
          typed = true;
        }
      }
      const shown = value.length > 60 ? value.slice(0, 57) + "…" : value;
      if (!submit) {
        const v = await toPage(tab.id, { type: "bodi:value", ref: field });
        return { ok: true, summary: `Typed “${shown}”.`, value: v?.value ?? null };
      }
      return acting(tab, async () => {
        let pressed = false;
        if (!plain) { try { await cdp.pressKey(tab.id, "Enter"); pressed = true; } catch { /* below */ } }
        if (!pressed) await toPage(tab.id, { type: "bodi:key", ref: field, key: "Enter" });
        return { ok: true, summary: `Typed “${shown}” and pressed Enter.` };
      });
    },

    async press_key({ tabId, key, ref }) {
      const { tab, error } = await pageTab(tabId);
      if (error) return { ok: false, error };
      if (!cdp.parseKey(key)) return { ok: false, error: "Unsupported key. Use names like Enter, Escape, Tab, ArrowDown, PageDown, Space, a letter, or combos like Ctrl+A." };
      if (ref) { const f = await toPage(tab.id, { type: "bodi:focus", ref }); if (!f?.ok) return f; }
      return acting(tab, async () => {
        try { await cdp.pressKey(tab.id, key); return { ok: true, summary: `Pressed ${key}.` }; }
        catch { return toPage(tab.id, { type: "bodi:key", ref, key }); }
      });
    },

    async scroll_page({ tabId, direction, amount, to, ref }) {
      const { tab, error } = await pageTab(tabId);
      if (error) return { ok: false, error };
      const r = await toPage(tab.id, { type: "bodi:scroll", direction, amount, to, ref });
      if (!r?.ok || r.moved || r.moreLoaded || to || ref) return r;
      // Nothing moved: pages like YouTube Shorts and some web apps only react to a real wheel.
      return wheelScroll(tab, direction, amount, r);
    },

    async take_screenshot({ tabId }) {
      const { tab, error } = await pageTab(tabId);
      if (error) return { ok: false, error };
      await loaded(tab.id);
      let shot;
      try { shot = await capturePage(tab.id); }
      catch { return { ok: false, error: "Chrome wouldn't let Bodi capture that tab (DevTools may be open on it). Use get_page_text or inspect_page instead." }; }
      const now = await chrome.tabs.get(tab.id).catch(() => tab);
      return { ok: true, summary: `Took a screenshot of “${(now.title || hostOf(now.url)).slice(0, 70)}”.`, tab: tabInfo(now), width: shot.width, height: shot.height, image: { mime: shot.mime, data: shot.data } };
    },

    async get_page_text({ tabId, offset, find, viewportOnly }) {
      const { tab, error } = await pageTab(tabId);
      if (error) return { ok: false, error };
      const r = await toPage(tab.id, { type: "bodi:text", offset, find, viewportOnly });
      return r?.ok ? { ...r, tabId: tab.id } : r;
    },

    async select_option({ tabId, ref, option }) {
      const { tab, error } = await pageTab(tabId);
      if (error) return { ok: false, error };
      return acting(tab, () => toPage(tab.id, { type: "bodi:select", ref, option }));
    },

    async navigate_tab({ tabId, url, action }) {
      const { tab, error } = await pageTab(tabId);
      if (error && !(tabId !== undefined && url)) return { ok: false, error };
      const t = tab || await chrome.tabs.get(tabId).catch(() => null);
      if (!t) return { ok: false, error: "That tab isn't open." };
      return acting(t, async () => {
        if (url) {
          const u = webUrl(url);
          if (!u) return { ok: false, error: "not a web address" };
          await chrome.tabs.update(t.id, { url: u });
          return { ok: true, summary: `Went to ${hostOf(u)}.` };
        }
        try {
          if (action === "forward") await chrome.tabs.goForward(t.id);
          else if (action === "reload") await chrome.tabs.reload(t.id);
          else await chrome.tabs.goBack(t.id);
        } catch { return { ok: false, error: `There's no page to go ${action === "forward" ? "forward" : "back"} to.` }; }
        return { ok: true, summary: action === "forward" ? "Went forward." : action === "reload" ? "Reloaded." : "Went back." };
      });
    },

    async wait({ tabId, ms, text }) {
      const { tab, error } = await pageTab(tabId);
      if (error) return { ok: false, error };
      if (text) return toPage(tab.id, { type: "bodi:wait", text, ms });
      await sleep(Math.min(10000, Math.max(200, Number(ms) || 1500)));
      await loaded(tab.id, 5000);
      return { ok: true, summary: "Waited." };
    },
  };
}

/**
 * @param {object} deps { postEvent(type, data), notify(id, title, msg), refreshSession(), pairing(), savePairing(patch), confirm(text, { publicText }) → Promise<"yes" | "no" | "unanswered"> }
 */
const UNANSWERED = "the confirmation got no answer in time, so nothing was closed (the user did not say no). Ask again when you're at your laptop";

export function makeTools(deps) {
  let approvalUnanswered = false;
  return {
    ...pageTools(),

    async get_current_tab() { const t = await currentTab(); return t ? { ok: true, tab: tabInfo(t) } : { ok: false, error: "no active tab" }; },

    async list_tabs({ query }) {
      let tabs = (await chrome.tabs.query({})).filter((t) => !String(t.url || "").startsWith("chrome-extension://")).map(tabInfo);
      if (query) { const q = String(query).toLowerCase(); tabs = tabs.filter((t) => t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q)); }
      return { ok: true, count: tabs.length, tabs: tabs.slice(0, 50) };
    },

    async read_page({ tabId }) {
      const t = tabId === undefined ? await currentTab() : (await existing([tabId]))[0];
      if (!t) return { ok: false, error: "tab not found" };
      let page = null;
      try { page = await chrome.tabs.sendMessage(t.id, { type: "bodi:page" }); } catch { /* no content script on this page */ }
      return { ok: true, tab: tabInfo(t), page: page || null };
    },

    async get_focus_status() {
      const p = await deps.pairing();
      const s = p?.session || {};
      const left = s.endsAt ? Math.max(0, Math.round((Date.parse(s.endsAt) - Date.now()) / 60000)) : null;
      return { ok: true, session: s.status ? { task: s.task, status: s.status, minutesLeft: left } : null, outline: p?.plan?.outline || [], alwaysBlock: (await get("alwaysBlock")) || [], alwaysAllow: (await get("alwaysAllow")) || [] };
    },

    async open_blank_tab({ background }) {
      const tab = await chrome.tabs.create({ active: !background });
      return { ok: true, tabId: tab.id, summary: "Opened a new tab." };
    },

    async open_url({ url, background }) {
      const u = webUrl(url); if (!u) return { ok: false, error: "not a web address" };
      const t = await chrome.tabs.create({ url: u, active: !background });
      return { ok: true, tabId: t.id, summary: `Opened ${hostOf(u)}.` };
    },

    async web_search({ query, site, background }) {
      const make = SEARCH[site] || SEARCH.google;
      const t = await chrome.tabs.create({ url: make(encodeURIComponent(String(query).slice(0, 300))), active: !background });
      return { ok: true, tabId: t.id, summary: `Searched ${site && site !== "google" ? site + " " : ""}for “${query}”.` };
    },

    // Look-ups that never leave a tab behind: research reads a results list, preview_page one page.
    async research({ query }) { return research(query); },

    async preview_page({ url }) {
      const u = webUrl(url); if (!u) return { ok: false, error: "not a web address" };
      return previewPage(u);
    },

    async new_document({ kind, background }) {
      const [url, label] = DOCS[kind] || DOCS.doc;
      const t = await chrome.tabs.create({ url, active: !background });
      return { ok: true, tabId: t.id, summary: `Opened a new ${label}.` };
    },

    async open_workspace({ title, color, documents, urls, searches, background }) {
      const list = [
        ...(documents || []).filter((k) => DOCS[k]).map((k) => ({ url: DOCS[k][0], label: DOCS[k][1] })),
        ...(urls || []).map(webUrl).filter(Boolean).map((u) => ({ url: u, label: hostOf(u) })),
        ...(searches || []).map((q) => ({ url: (SEARCH[q.site] || SEARCH.google)(encodeURIComponent(String(q.query).slice(0, 200))), label: `${q.site || "google"} search for “${q.query}”` })),
      ].slice(0, 10);
      if (!list.length) return { ok: false, error: "nothing to open" };
      const tabs = [];
      for (const [i, x] of list.entries()) tabs.push(await chrome.tabs.create({ url: x.url, active: !background && i === 0 }));
      let grouped = false;
      try {
        const groupId = await chrome.tabs.group({ tabIds: tabs.map((t) => t.id), createProperties: { windowId: tabs[0].windowId } });
        await chrome.tabGroups.update(groupId, { title: String(title || "Bodi").slice(0, 40), color: color || "blue" });
        grouped = true;
      } catch { /* grouping is a nice-to-have */ }
      const made = list.filter((x, i) => i < (documents || []).length).map((x) => `a new ${x.label}`);
      const rest = list.length - made.length;
      return { ok: true, tabIds: tabs.map((t) => t.id), opened: list.map((x) => x.label),
        summary: `Opened ${[...made, rest ? plural(rest, "research tab") : ""].filter(Boolean).join(" and ")}${grouped ? ` in a “${title}” tab group` : ""}.` };
    },

    async compose_email({ to, subject, body }) {
      const q = new URLSearchParams({ view: "cm", fs: "1" });
      if (to) q.set("to", String(to).slice(0, 300));
      if (subject) q.set("su", String(subject).slice(0, 200));
      if (body) q.set("body", String(body).slice(0, 2000));
      const t = await chrome.tabs.create({ url: `https://mail.google.com/mail/?${q}`, active: true });
      return { ok: true, tabId: t.id, summary: `Opened a Gmail draft${to ? ` to ${to}` : ""}${subject ? ` about “${String(subject).slice(0, 60)}”` : ""}, ready for you to send.` };
    },

    async create_event({ title, start, end, details, location }) {
      const q = new URLSearchParams({ action: "TEMPLATE", text: String(title).slice(0, 150) });
      const dates = calRange(start, end);
      if (dates) q.set("dates", dates);
      if (details) q.set("details", String(details).slice(0, 500));
      if (location) q.set("location", String(location).slice(0, 150));
      const t = await chrome.tabs.create({ url: `https://calendar.google.com/calendar/render?${q}`, active: true });
      return { ok: true, tabId: t.id, summary: `Opened a calendar event “${String(title).slice(0, 60)}”${start ? ` for ${start.replace("T", " ")}` : ""}; press Save to add it.` };
    },

    async focus_tab({ tabId }) {
      const [t] = await existing([tabId]); if (!t) return { ok: false, error: "tab not found" };
      await chrome.tabs.update(t.id, { active: true }); await chrome.windows.update(t.windowId, { focused: true });
      return { ok: true, summary: `Switched to ${t.title ? `“${t.title.slice(0, 60)}”` : "that tab"}.` };
    },

    async group_tabs({ tabIds, title, color }) {
      const tabs = await existing(tabIds); if (!tabs.length) return { ok: false, error: "none of those tabs are open" };
      const groupId = await chrome.tabs.group({ tabIds: tabs.map((t) => t.id), createProperties: { windowId: tabs[0].windowId } });
      await chrome.tabGroups.update(groupId, { title: String(title || "Bodi").slice(0, 40), color: color || "blue" });
      return { ok: true, groupId, summary: `Grouped ${plural(tabs.length, "tab")} as “${title}”.` };
    },

    async ungroup_tabs({ tabIds }) {
      const tabs = await existing(tabIds); if (!tabs.length) return { ok: false, error: "none of those tabs are open" };
      await chrome.tabs.ungroup(tabs.map((t) => t.id));
      return { ok: true, summary: `Ungrouped ${plural(tabs.length, "tab")}.` };
    },

    async pin_tabs({ tabIds, pinned }) {
      const tabs = await existing(tabIds); if (!tabs.length) return { ok: false, error: "none of those tabs are open" };
      for (const t of tabs) await chrome.tabs.update(t.id, { pinned: pinned !== false });
      return { ok: true, summary: `${pinned === false ? "Unpinned" : "Pinned"} ${plural(tabs.length, "tab")}.` };
    },

    async mute_tabs({ tabIds, all_audible, muted }) {
      const tabs = all_audible ? await chrome.tabs.query(muted === false ? {} : { audible: true }) : await existing(tabIds);
      const target = muted === false ? tabs.filter((t) => t.mutedInfo?.muted) : tabs;
      for (const t of target) await chrome.tabs.update(t.id, { muted: muted !== false });
      return { ok: true, summary: target.length ? `${muted === false ? "Unmuted" : "Muted"} ${plural(target.length, "tab")}.` : "No tabs were playing sound." };
    },

    async close_tabs({ tabIds }) {
      const tabs = await existing(tabIds); if (!tabs.length) return { ok: false, error: "none of those tabs are open" };
      // One unanswered prompt per request is enough: don't make the user wait through a second one.
      if (approvalUnanswered) return { ok: false, unanswered: true, error: UNANSWERED };
      const names = tabs.slice(0, 5).map((t) => t.title?.slice(0, 40) || hostOf(t.url)).join(", ");
      const hosts = [...new Set(tabs.map((t) => hostOf(t.url)).filter(Boolean))];
      const answer = await deps.confirm(`Close ${plural(tabs.length, "tab")}? ${names}${tabs.length > 5 ? "…" : ""}`, {
        // Pages that aren't Bodi's own only ever see the sites, never tab titles.
        publicText: `Close ${plural(tabs.length, "tab")}${hosts.length ? ` from ${hosts.slice(0, 4).join(", ")}${hosts.length > 4 ? "…" : ""}` : ""}?`,
      });
      if (answer === "unanswered") { approvalUnanswered = true; return { ok: false, unanswered: true, error: UNANSWERED }; }
      if (answer !== true && answer !== "yes") return { ok: false, error: "the user pressed Keep open, so nothing was closed", declined: true };
      await chrome.tabs.remove(tabs.map((t) => t.id));
      return { ok: true, summary: `Closed ${plural(tabs.length, "tab")}.` };
    },

    async reload_tab({ tabId }) {
      const [t] = await existing([tabId]); if (!t) return { ok: false, error: "tab not found" };
      await chrome.tabs.reload(t.id); return { ok: true, summary: "Reloaded the tab." };
    },

    async new_window({ urls }) {
      const list = (urls || []).map(webUrl).filter(Boolean).slice(0, 6);
      if (!list.length) return { ok: false, error: "no web addresses" };
      const w = await chrome.windows.create({ url: list, focused: true });
      return { ok: true, windowId: w.id, summary: `Opened a new window with ${plural(list.length, "tab")}.` };
    },

    async start_focus({ task, duration }) {
      const r = await deps.postEvent("session_started", { task, duration });
      if (!r.ok) return { ok: false, error: r.reason || "could not start" };
      await local.set({ lastTransition: null }); await deps.refreshSession();
      deps.notify("bodi-cmd", "Focus started", `${task} · ${duration} min.`);
      return { ok: true, summary: `Started a ${duration} minute focus block on ${task}.` };
    },

    async start_break({ duration }) {
      const r = await deps.postEvent("break_started", { duration: duration ?? 5 });
      if (!r.ok) return { ok: false, error: r.reason || "could not start the break" };
      await deps.refreshSession();
      const back = (await chrome.storage.local.get("breakResume")).breakResume;
      return { ok: true, summary: back ? `Started a ${duration ?? 5} minute break. Focus and Bodi Vision are paused and come back on their own after.` : `Started a ${duration ?? 5} minute break.` };
    },

    async stop_focus() {
      const r = await deps.postEvent("session_stopped", {});
      if (!r.ok) return { ok: false, error: r.reason || "could not stop" };
      await deps.refreshSession();
      return { ok: true, summary: "Stopped your focus session." };
    },

    async set_outline({ items }) {
      const list = (items || []).map((s) => String(s).slice(0, 80)).filter(Boolean).slice(0, 8);
      const p = await deps.pairing();
      await deps.savePairing({ plan: { ...(p?.plan || {}), outline: list } });
      return { ok: true, summary: `Added a ${list.length}-step plan to the Bodi popup.` };
    },

    async block_site({ domain: d }) {
      const s = domain(d); if (!s) return { ok: false, error: "not a domain" };
      await setList("alwaysAllow", (l) => l.filter((x) => x !== s));
      await setList("alwaysBlock", (l) => (matches(s, l) ? l : [...l, s]));
      return { ok: true, summary: `Blocked ${s} during focus.` };
    },

    async unblock_site({ domain: d }) {
      const s = domain(d); if (!s) return { ok: false, error: "not a domain" };
      await setList("alwaysBlock", (l) => l.filter((x) => x !== s && !x.endsWith("." + s) && !x.startsWith(s + "/")));
      return { ok: true, summary: `Unblocked ${s}.` };
    },

    async allow_site({ domain: d }) {
      const s = domain(d); if (!s) return { ok: false, error: "not a domain" };
      await setList("alwaysBlock", (l) => l.filter((x) => x !== s));
      await setList("alwaysAllow", (l) => (l.includes(s) ? l : [...l, s]));
      return { ok: true, summary: `Always allowing ${s}.` };
    },

    async set_reminder({ minutes, message }) {
      const m = Math.min(720, Math.max(1, Math.round(Number(minutes) || 0)));
      const id = `bodi-remind-${Date.now()}`;
      const reminders = (await get("reminders")) || {};
      reminders[id] = String(message || "Time to check in.").slice(0, 200);
      await local.set({ reminders });
      await chrome.alarms.create(id, { delayInMinutes: m });
      return { ok: true, summary: `I'll remind you in ${plural(m, "minute")}: ${reminders[id]}` };
    },

    async notify({ title, message }) {
      deps.notify("bodi-agent", title || "Bodi", String(message).slice(0, 200));
      return { ok: true, summary: "Sent you a desktop notification." };
    },

    async add_bookmark({ url, title }) {
      let u = url ? webUrl(url) : null, name = title;
      if (!url) { const t = await currentTab(); u = t ? webUrl(t.url) : null; name = name || t?.title; }
      if (!u) return { ok: false, error: "nothing to bookmark" };
      await chrome.bookmarks.create({ url: u, title: String(name || hostOf(u)).slice(0, 120) });
      return { ok: true, summary: `Bookmarked ${name ? `“${String(name).slice(0, 60)}”` : hostOf(u)}.` };
    },
  };
}

/** Fire a reminder alarm created by set_reminder. Returns true if it handled the alarm. */
export async function fireReminder(name, notify) {
  if (!name.startsWith("bodi-remind-")) return false;
  const reminders = (await get("reminders")) || {};
  const msg = reminders[name];
  delete reminders[name];
  await local.set({ reminders });
  if (msg) notify("bodi-remind", "Reminder from Bodi", msg);
  return true;
}
