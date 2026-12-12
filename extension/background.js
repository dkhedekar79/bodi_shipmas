// Bodi service worker: pairing, heartbeat, command polling, browser-distraction events,
// and the bridge that turns Bodi Vision triggers into nudges and backend events.
// The service worker never touches the camera; Bodi Vision runs in its own extension page.
import { api, ApiError, SITE_URL } from "./lib/api.js";
import { planFocus } from "./lib/ai.js";

const TICK = "bodi-tick";
const TIMER = "bodi-timer";
const BLOCKED_PAGE = "blocked/blocked.html";
const BREAK_MINUTES = 5;
const VISION_PAGE = "vision/vision.html";
const DISTRACTION_COOLDOWN_MS = 120_000;
export const DEFAULT_BLOCKLIST = ["youtube.com", "tiktok.com", "instagram.com", "x.com", "twitter.com", "reddit.com", "facebook.com", "netflix.com", "twitch.tv"];

const local = chrome.storage.local;
const get = async (k) => (await local.get(k))[k];
const set = (o) => local.set(o);

// ---------- lifecycle ----------
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (!(await get("blocklist"))) await set({ blocklist: DEFAULT_BLOCKLIST });
  if (!(await get("siteMode"))) await set({ siteMode: "block" });
  await set({ visionActive: false });
  ensureAlarm();
  if (reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("popup/popup.html?welcome=1") });
});
chrome.runtime.onStartup.addListener(async () => { await set({ visionActive: false }); ensureAlarm(); });
function ensureAlarm() { chrome.alarms.create(TICK, { periodInMinutes: 0.5 }); }
chrome.alarms.onAlarm.addListener((a) => { if (a.name === TICK || a.name === TIMER) tick(); });

// ---------- pairing ----------
async function pairing() { return (await get("pairing")) || null; }

async function pair(code, extra = {}) {
  const r = await api.pair(code);
  await set({ pairing: { token: r.token, sessionId: r.sessionId, session: r.session, pairedAt: new Date().toISOString(), ...extra }, lastTransition: null });
  ensureAlarm();
  await heartbeat();
  return r.session;
}

async function unpair({ remote = true } = {}) {
  const p = await pairing();
  if (p && remote) { try { await api.disconnect(p.token); } catch { /* already revoked or offline */ } }
  await local.remove(["pairing", "eventQueue", "lastTransition", "allowUntil"]);
  chrome.alarms.clear(TIMER);
}

async function authFailed(e) {
  if (e instanceof ApiError && e.status === 401) { await unpair({ remote: false }); return true; }
  return false;
}

// ---------- events (with a small retry queue; server dedupes by eventId) ----------
async function postEvent(type, data = {}) {
  const p = await pairing();
  if (!p) return { ok: false, reason: "not_paired" };
  const ev = { eventId: crypto.randomUUID(), type, data, occurredAt: new Date().toISOString() };
  try {
    await api.event(p.token, ev.type, ev.data, ev.eventId, ev.occurredAt);
    return { ok: true };
  } catch (e) {
    if (await authFailed(e)) return { ok: false, reason: "unpaired" };
    if (e.status === 0 || e.status >= 500 || e.status === 429) {
      const q = (await get("eventQueue")) || [];
      q.push(ev); await set({ eventQueue: q.slice(-20) });
      return { ok: false, reason: "queued" };
    }
    return { ok: false, reason: e.code };
  }
}

async function flushQueue(token) {
  const q = (await get("eventQueue")) || [];
  if (!q.length) return;
  const keep = [];
  for (const ev of q) {
    if (Date.now() - Date.parse(ev.occurredAt) > 23 * 3600_000) continue; // server rejects >24h old
    try { await api.event(token, ev.type, ev.data, ev.eventId, ev.occurredAt); }
    catch (e) { if (e.status === 0 || e.status >= 500 || e.status === 429) keep.push(ev); }
  }
  await set({ eventQueue: keep });
}

// ---------- heartbeat + session + commands ----------
async function heartbeat() {
  const p = await pairing();
  if (!p) return;
  const visionActive = !!(await get("visionActive"));
  try { await api.event(p.token, "heartbeat", { visionEnabled: visionActive }); }
  catch (e) { await authFailed(e); }
}

async function refreshSession() {
  const p = await pairing();
  if (!p) return null;
  try {
    const r = await api.session(p.token);
    await set({ pairing: { ...(await pairing()), session: r.session, connections: r.connections } });
    scheduleTimer(r.session);
    return r.session;
  } catch (e) { await authFailed(e); return p.session; }
}

async function pollCommands() {
  const p = await pairing();
  if (!p) return;
  let cmds = [];
  try { cmds = (await api.commands(p.token)).commands || []; } catch (e) { await authFailed(e); return; }
  for (const c of cmds) {
    if (c.status && c.status !== "pending") continue;
    try { await runCommand(c); await api.ack(p.token, c.id, "executed"); }
    catch (e) { try { await api.ack(p.token, c.id, "failed", String(e?.message || e).slice(0, 200)); } catch { /* retry next poll */ } }
  }
  if (cmds.length) await refreshSession();
}

async function runCommand(c) {
  const pl = c.payload || {};
  switch (c.type) {
    case "setup_workspace":
      for (const u of (pl.urls || []).slice(0, 3)) if (/^https:\/\//.test(u)) await chrome.tabs.create({ url: u, active: false });
      await postEvent("session_started", { task: pl.task, duration: pl.duration });
      await set({ pairing: { ...(await pairing()), plan: { outline: pl.outline || [], urls: pl.urls || [] } }, lastTransition: null });
      notify("bodi-cmd", "Workspace ready", `${pl.task} · ${pl.duration} min. Lock in!`);
      break;
    case "start_focus":
      await postEvent("session_started", { task: pl.task, duration: pl.duration });
      await set({ lastTransition: null });
      notify("bodi-cmd", "Focus started", `${pl.task} · ${pl.duration} min.`);
      break;
    case "start_break":
      await postEvent("break_started", { duration: pl.duration ?? 5 });
      notify("bodi-cmd", "Break time", `${pl.duration ?? 5} minutes. Stretch, water, walk.`);
      break;
    case "stop_focus":
      await postEvent("session_stopped", {});
      break;
    default:
      throw new Error("unsupported command");
  }
}

// ---------- focus timer (a paired extension owns timer transitions) ----------
function scheduleTimer(ses) {
  if (!ses?.endsAt || !(ses.status === "active" || ses.status === "break")) { chrome.alarms.clear(TIMER); return; }
  chrome.alarms.create(TIMER, { when: Math.max(Date.now() + 1000, Date.parse(ses.endsAt) + 500) });
}

async function advanceTimer() {
  const p = await pairing();
  const ses = p?.session;
  if (!ses?.endsAt || Date.now() < Date.parse(ses.endsAt)) return;
  const key = `${ses.status}:${ses.endsAt}`;
  if ((await get("lastTransition")) === key) return;
  if (ses.status === "active") {
    await set({ lastTransition: key });
    await postEvent("break_started", { duration: BREAK_MINUTES });
    notify("bodi-timer", "Focus block complete", `Nice work on “${ses.task}”. Take ${BREAK_MINUTES} minutes: water, stretch, walk.`);
  } else if (ses.status === "break") {
    await set({ lastTransition: key });
    await postEvent("break_ended", {});
    notify("bodi-timer", "Break's over", "Session complete. Start another block from the Bodi popup when you're ready.");
  } else return;
  await refreshSession();
}

/** Start a session from the popup: create it, pair this browser to it, and let the planner set up the workspace. */
async function startSession({ task, duration, workspace }) {
  task = String(task || "").replace(/\s+/g, " ").trim().slice(0, 200);
  duration = Math.round(Number(duration));
  if (!task) throw Object.assign(new Error("Tell Bodi what you're working on."), { code: "invalid_task" });
  if (!(duration >= 1 && duration <= 90)) throw Object.assign(new Error("Focus blocks are 1 to 90 minutes."), { code: "invalid_duration" });
  await unpair();
  const s = await api.createSession(task, duration);
  await pair(s.pairingCode, { webToken: s.token, startedHere: true });
  let plan = null;
  if (workspace) {
    try {
      const r = await planFocus(s.token, `Start ${task} for ${duration} minutes`);
      if (r?.ok && r.command?.type === "setup_workspace") {
        const pl = r.command.payload;
        for (const u of (pl.urls || []).slice(0, 3)) if (/^https:\/\//.test(u)) await chrome.tabs.create({ url: u, active: false });
        plan = { outline: pl.outline || [], urls: pl.urls || [], engine: r.engine, simulated: r.simulated };
      }
    } catch { /* planner is optional; the session is already running */ }
  }
  await set({ pairing: { ...(await pairing()), plan } });
  await refreshSession();
  return { session: (await pairing()).session, plan };
}

let ticking = false;
async function tick() {
  if (ticking) return; ticking = true;
  try {
    const p = await pairing();
    if (!p) return;
    await heartbeat();
    await flushQueue(p.token);
    await pollCommands();
    await refreshSession();
    await advanceTimer();
  } finally { ticking = false; }
}

// ---------- browser distraction ----------
function hostOf(url) { try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.hostname.toLowerCase().replace(/^www\./, "") : null; } catch { return null; } }
function matchDomain(host, list) { return list.find((d) => host === d || host.endsWith("." + d)) || null; }

async function checkTab(tab) {
  if (!tab?.active || !tab.url) return;
  const host = hostOf(tab.url);
  if (!host) return;
  const p = await pairing();
  if (!p || p.session?.status !== "active") return;
  const domain = matchDomain(host, (await get("blocklist")) || DEFAULT_BLOCKLIST);
  if (!domain) return;
  const allow = (await get("allowUntil")) || {};
  const allowed = (allow[domain] || 0) > Date.now();
  if (!allowed && ((await get("siteMode")) || "block") === "block") {
    // Only the domain goes in the URL; the blocked page never sends anything anywhere.
    chrome.tabs.update(tab.id, { url: chrome.runtime.getURL(`${BLOCKED_PAGE}?d=${encodeURIComponent(domain)}`) });
  }
  const last = (await get("lastDistraction")) || {};
  if (Date.now() - (last[domain] || 0) < DISTRACTION_COOLDOWN_MS) return;
  last[domain] = Date.now(); await set({ lastDistraction: last });
  await postEvent("browser_distraction", { domain });
  if (allowed || ((await get("siteMode")) || "block") === "nudge") notify("bodi-drift", "Bodi noticed a detour", `${domain} during “${p.session.task}”. Back to it?`);
}
chrome.tabs.onActivated.addListener(async ({ tabId }) => { try { checkTab(await chrome.tabs.get(tabId)); } catch { /* tab gone */ } });
chrome.tabs.onUpdated.addListener((_id, info, tab) => { if (info.url || info.status === "complete") checkTab(tab); });

// ---------- notifications ----------
function notify(id, title, message) {
  chrome.notifications.create(`${id}-${Date.now()}`, { type: "basic", iconUrl: chrome.runtime.getURL("icons/icon128.png"), title, message, priority: 0 });
}
chrome.notifications.onClicked.addListener((id) => {
  if (id.startsWith("bodi-vision")) openVision();
  chrome.notifications.clear(id);
});

// ---------- Bodi Vision bridge ----------
async function openVision() {
  const url = chrome.runtime.getURL(VISION_PAGE);
  const [existing] = await chrome.tabs.query({ url });
  if (existing) { await chrome.tabs.update(existing.id, { active: true }); await chrome.windows.update(existing.windowId, { focused: true }); return existing; }
  return chrome.tabs.create({ url });
}

async function visionTrigger(msg) {
  const settings = msg.settings || {};
  const confidence = Math.min(1, Math.max(0, Number(msg.confidence) || 0));
  const duration = Math.min(3600, Math.max(0, Math.round(Number(msg.duration) || 0)));
  if (settings.notify !== false) notify("bodi-vision", "Quick check-in from Bodi", "Your camera may have spotted a phone. Still on task?");
  let sent = { ok: false, reason: "events_off" };
  if (settings.sendEvents !== false) sent = await postEvent("phone_detected", { confidence, duration });
  const log = (await get("visionLog")) || [];
  log.unshift({ at: new Date().toISOString(), confidence, duration, sent: sent.ok, reason: sent.reason || null });
  await set({ visionLog: log.slice(0, 30) });
  return sent;
}

// ---------- messages from popup and Bodi Vision ----------
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  const handlers = {
    "pair": () => pair(msg.code),
    "unpair": () => unpair(),
    "state": async () => ({ pairing: await pairing(), siteMode: (await get("siteMode")) || "block", visionActive: !!(await get("visionActive")), visionState: (await get("visionState")) || "inactive", siteUrl: SITE_URL }),
    "refresh": async () => { await tick(); return { pairing: await pairing() }; },
    "open-vision": () => openVision().then(() => true),
    "vision:status": async () => {
      const was = !!(await get("visionActive"));
      await set({ visionActive: !!msg.active, visionState: msg.state || (msg.active ? "monitoring" : "inactive") });
      if (was !== !!msg.active) await heartbeat();
      return true;
    },
    "vision:trigger": () => visionTrigger(msg),
    "start-session": () => startSession(msg),
    "allow-site": async () => {
      const allow = (await get("allowUntil")) || {};
      allow[msg.domain] = Date.now() + 5 * 60_000;
      await set({ allowUntil: allow });
      return true;
    },
    "session-event": () => postEvent(msg.eventType, msg.data || {}).then(async (r) => { await refreshSession(); return r; }),
  };
  const h = handlers[msg?.type];
  if (!h) return false;
  Promise.resolve().then(h).then((data) => reply({ ok: true, data }), (e) => reply({ ok: false, error: e?.code || String(e?.message || e), message: e?.message }));
  return true;
});

// Vision tab closed: monitoring stops with it.
chrome.tabs.onRemoved.addListener(async () => {
  if (!(await get("visionActive"))) return;
  const url = chrome.runtime.getURL(VISION_PAGE);
  const tabs = await chrome.tabs.query({ url });
  if (!tabs.length) { await set({ visionActive: false, visionState: "inactive" }); heartbeat(); }
});
