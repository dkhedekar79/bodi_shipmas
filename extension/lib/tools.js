// Chrome actions the Bodi agent can run, one function per tool name in web/lib/agent-tools.ts.
// The backend already validated the arguments; we re-check the risky bits (URLs, ids) here because
// this is where things actually happen. Each tool returns { ok, summary?, ...data } for the model.
import { matches, domainOf } from "./context.js";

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

/**
 * @param {object} deps { postEvent(type, data), notify(id, title, msg), refreshSession(), pairing(), savePairing(patch), confirm(text) → Promise<boolean> }
 */
export function makeTools(deps) {
  const inspected = new Map();
  return {
    async inspect_page({ tabId, query, linkHost }) {
      if (!Number.isInteger(tabId)) return { ok: false, error: "A tab ID is required." };
      inspected.delete(tabId);
      // Wait for document-idle injection and, on search pages, dynamically rendered results.
      let inspectedPage = null;
      for (let attempt = 0; attempt < 12; attempt++) {
        const tab = await chrome.tabs.get(tabId).catch(() => null);
        if (!tab || tab.incognito || !webUrl(tab.pendingUrl || tab.url)) return { ok: false, error: "This tab cannot be inspected." };
        if (tab.pendingUrl) {
          inspectedPage = null;
        } else {
          try {
            const page = await chrome.tabs.sendMessage(tabId, { type: "bodi:inspect", query, linkHost }, { frameId: 0 });
            if (page?.ok) {
              inspectedPage = { ...page, tab: tabInfo(tab) };
              if (page.controls.length || !(query || linkHost)) break;
            }
          } catch { inspectedPage = null; }
        }
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      if (inspectedPage) {
        inspected.set(tabId, new Set(inspectedPage.controls.map(control => control.ref)));
        return inspectedPage;
      }
      return { ok: false, error: "Chrome could not inspect that page. It may still be loading or restricted." };
    },

    async click_control({ tabId, ref }) {
      const controls = inspected.get(tabId);
      if (!controls?.delete(ref)) return { ok: false, error: "Inspect the tab and use a control from that result." };
      const tab = await chrome.tabs.get(tabId);
      if (tab.pendingUrl || !webUrl(tab.url)) return { ok: false, error: "The tab is navigating. Inspect it again once it loads." };
      try {
        return await chrome.tabs.sendMessage(tabId, { type: "bodi:activate", ref }, { frameId: 0 });
      } catch {
        return { ok: false, error: "Chrome lost contact with that page. Inspect the tab to check what happened." };
      }
    },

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
      const names = tabs.slice(0, 5).map((t) => t.title?.slice(0, 40) || hostOf(t.url)).join(", ");
      const ok = await deps.confirm(`Close ${plural(tabs.length, "tab")}? ${names}${tabs.length > 5 ? "…" : ""}`);
      if (!ok) return { ok: false, error: "the user said no, so nothing was closed", declined: true };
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
      await setList("alwaysBlock", (l) => l.filter((x) => x !== s && !x.endsWith("." + s)));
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
