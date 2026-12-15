// Bodi service worker: pairing, heartbeat, command polling, browser-distraction events,
// and the bridge that turns Bodi Vision triggers into nudges and backend events.
// The service worker never touches the camera; Bodi Vision runs in its own extension page.
import { api, ApiError, SITE_URL } from "./lib/api.js";
import { planFocus, judgePageAI } from "./lib/ai.js";
import { judgePage, matches as matchList, domainOf } from "./lib/context.js";
import { makeTools, fireReminder } from "./lib/tools.js";
import { runAgent } from "./lib/agent.js";
import { returnToWork } from "./lib/work-tabs.js";

const TICK = "bodi-tick";
const TIMER = "bodi-timer";
const BLOCKED_PAGE = "blocked/blocked.html";
const BREAK_MINUTES = 5;
const VISION_PAGE = "vision/vision.html";
const DISTRACTION_COOLDOWN_MS = 120_000;


const local = chrome.storage.local;
const get = async (k) => (await local.get(k))[k];
const set = (o) => local.set(o);

// ---------- lifecycle ----------
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (!(await get("alwaysBlock"))) await set({ alwaysBlock: [], alwaysAllow: [] });
  if (!(await get("siteMode"))) await set({ siteMode: "block" });
  if ((await get("smartAI")) === undefined) await set({ smartAI: true });
  await local.remove("blocklist"); // replaced by context-aware judging + user lists
  await set({ visionActive: false });
  ensureAlarm();
  // Reloads orphan the old isolated worlds. Put a fresh bridge in open web tabs
  // without reloading the pages or interrupting unsaved work.
  if (reason === "update") {
    for (const tab of await chrome.tabs.query({ url: ["https://*/*", "http://*/*"] })) {
      if (!tab.id || tab.discarded) continue;
      void chrome.scripting.executeScript({
        target: { tabId: tab.id }, files: ["content/context.js", "content/browser.js", "content/pet-style.js", "content/pet.js"],
      }).catch(() => {}); // e.g. Chrome Web Store
    }
  }
  // New installs continue the website's onboarding, which pairs this browser to the user's account.
  if (reason === "install") chrome.tabs.create({ url: new URL("/onboarding?installed=1", SITE_URL).href }).catch(() => openStudio());
});
chrome.runtime.onStartup.addListener(async () => { await set({ visionActive: false }); ensureAlarm(); });
function ensureAlarm() { chrome.alarms.create(TICK, { periodInMinutes: 0.5 }); }
chrome.alarms.onAlarm.addListener((a) => { if (a.name === TICK || a.name === TIMER) tick(); else fireReminder(a.name, notify); });

// ---------- pairing ----------
async function pairing() { return (await get("pairing")) || null; }

async function pair(code, extra = {}) {
  const r = await api.pair(code);
  await set({ pairing: { token: r.token, sessionId: r.sessionId, session: r.session, pairedAt: new Date().toISOString(), ...extra }, lastTransition: null });
  ensureAlarm();
  watchForPhone();
  await heartbeat();
  return r.session;
}

async function unpair({ remote = true } = {}) {
  const p = await pairing();
  clearTimeout(phoneTimer);
  phoneTimer = null;
  linkingUntil = 0;
  if (p && remote) { try { await api.disconnect(p.token); } catch { /* already revoked or offline */ } }
  await local.remove(["pairing", "commandReceipts", "eventQueue", "lastTransition", "sessionAllow", "workTabs"]);
  await chrome.storage.session.remove("petChat");
  chrome.alarms.clear(TIMER);
}

async function authFailed(e) {
  if (e instanceof ApiError && e.status === 401) { await unpair({ remote: false }); return true; }
  return false;
}

// ---------- events (with a small retry queue; server dedupes by eventId) ----------
// A break asked for mid-block (text, popup, agent) pauses Vision and remembers the block, so focus and
// Vision come back on their own when the break ends. A block that simply ran out ends normally.
async function noteBreak(type, p) {
  const ses = p?.session;
  if (type === "break_started" && ses?.status === "active" && ses.endsAt && Date.parse(ses.endsAt) - Date.now() > 60_000) {
    const minutesLeft = Math.min(90, Math.max(1, Math.round((Date.parse(ses.endsAt) - Date.now()) / 60_000)));
    const visionWasOn = !!(await get("visionActive"));
    await set({ breakResume: { task: ses.task, minutesLeft, visionWasOn } });
    if (visionWasOn) chrome.runtime.sendMessage({ type: "vision:control", action: "pause" }).catch(() => {});
  } else if (type === "session_stopped") await local.remove("breakResume");
}

async function postEvent(type, data = {}) {
  const p = await pairing();
  if (!p) return { ok: false, reason: "not_paired" };
  await noteBreak(type, p);
  const ev = { eventId: crypto.randomUUID(), type, data, occurredAt: new Date().toISOString() };
  try {
    await api.event(p.token, ev.type, ev.data, ev.eventId, ev.occurredAt);
    return { ok: true, eventId: ev.eventId };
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
  const visionCalibrated = !!(await get("visionCalibration"));
  try { await api.event(p.token, "heartbeat", { visionEnabled: visionActive, visionCalibrated }); }
  catch (e) { await authFailed(e); }
}

let refreshVersion = 0;
async function refreshSession() {
  const version = ++refreshVersion;
  const p = await pairing();
  if (!p) return null;
  try {
    const r = await api.session(p.token);
    if ((await pairing())?.token !== p.token || version !== refreshVersion) return null;
    const was = p.session?.status;
    await set({ pairing: { ...(await pairing()), session: r.session, connections: r.connections } });
    scheduleTimer(r.session);
    if (r.session.status === "stopped") {
      await local.remove("breakResume");
      if (was === "active" || was === "break") {
        chrome.runtime.sendMessage({ type: "vision:control", action: "pause" }).catch(() => {});
      }
    }
    if (r.connections?.phoneVerified || Date.now() < linkingUntil) schedulePhonePoll();
    // However the break ended (timer, text, button, command), bring Bodi Vision back if it was on.
    if (was === "break" && r.session?.status === "active") await restoreVisionAfterBreak();
    return r.session;
  } catch (e) { await authFailed(e); return p.session; }
}

/** Turn the camera and monitoring back on after a break, if Vision was on before it. */
async function restoreVisionAfterBreak() {
  const back = await get("breakResume");
  await local.remove("breakResume");
  if (!back?.visionWasOn) return;
  const base = chrome.runtime.getURL(VISION_PAGE);
  const tabs = await chrome.tabs.query({ url: `${base}*` }).catch(() => []);
  const monitor = tabs.find(isMainTab);
  if (monitor) {
    const r = await chrome.runtime.sendMessage({ type: "vision:control", action: "resume" }).catch(() => null);
    if (r?.ok) return;
    await chrome.tabs.update(monitor.id, { url: `${base}?autostart=1` }).catch(() => {});
    return;
  }
  // No Vision tab (closed during the break): open one in the background and let it start the camera.
  await chrome.tabs.create({ url: `${base}?autostart=1`, active: false }).catch(() => {});
}

// The 30 s alarm handles wakeups and full session sync. Between ticks only check the
// command queue, and only while a phone is linked or setup is in progress.
let phoneTimer = null, linkingUntil = 0, pendingPoll = null;
const LINKING_WINDOW_MS = 120_000;
const CHAT_WINDOW_MS = 180_000; // keep checking quickly while someone is chatting on the site
function watchForPhone() {
  linkingUntil = Date.now() + LINKING_WINDOW_MS;
  schedulePhonePoll();
}
function watchForCommands() {
  linkingUntil = Math.max(linkingUntil, Date.now() + CHAT_WINDOW_MS);
  schedulePhonePoll();
}
function schedulePhonePoll(delay = 2500) {
  if (phoneTimer) return;
  phoneTimer = setTimeout(async () => {
    phoneTimer = null;
    const p = await pairing();
    if (!p || (!p.connections?.phoneVerified && Date.now() >= linkingUntil)) return;
    const ok = await pollCommands().catch(() => false);
    schedulePhonePoll(ok ? 2500 : 10_000);
  }, delay);
}

function pollCommands() {
  if (!pendingPoll) pendingPoll = drainCommands().finally(() => { pendingPoll = null; });
  return pendingPoll;
}

async function drainCommands() {
  const p = await pairing();
  if (!p) return false;
  let cmds;
  try { cmds = (await api.commands(p.token)).commands || []; }
  catch (e) {
    if ((await pairing())?.token === p.token) await authFailed(e);
    return false;
  }
  if (!cmds.length) {
    if (await get("commandReceipts")) await local.remove("commandReceipts");
    return true;
  }
  // Remember completed work until the server accepts the acknowledgement, even across worker restarts.
  const receipts = (await get("commandReceipts")) || {};
  for (const c of cmds) {
    if ((await pairing())?.token !== p.token) return false;
    if ((c.status && c.status !== "pending") || Date.parse(c.expiresAt) <= Date.now()) continue;
    if (!receipts[c.id]) {
      try {
        const report = await runCommand(c);
        receipts[c.id] = { status: "executed", ...(report && { report }) };
      }
      catch (e) { receipts[c.id] = { status: "failed", error: String(e?.message || e).slice(0, 200) }; }
      await set({ commandReceipts: receipts });
    }
    const { status, error, report } = receipts[c.id];
    if (report) {
      try { await api.agentReply(p.token, report); }
      catch { return false; } // Only retry the report, never the browser action.
      delete receipts[c.id].report;
      await set({ commandReceipts: receipts });
    }
    try { await api.ack(p.token, c.id, status, error); }
    catch { return false; }
    delete receipts[c.id];
    await set({ commandReceipts: receipts });
  }
  await refreshSession();
  return true;
}

async function commandEvent(type, data) {
  const event = await postEvent(type, data);
  if (!event.ok) throw new Error(event.reason || "Timer change was not confirmed");
}

async function runCommand(c) {
  const pl = c.payload || {};
  switch (c.type) {
    case "setup_workspace":
      for (const u of (pl.urls || []).slice(0, 3)) if (/^https:\/\//.test(u)) await chrome.tabs.create({ url: u, active: false });
      await commandEvent("session_started", { task: pl.task, duration: pl.duration });
      await set({ pairing: { ...(await pairing()), plan: { outline: pl.outline || [], urls: pl.urls || [] } }, lastTransition: null });
      notify("bodi-cmd", "Workspace ready", `${pl.task} · ${pl.duration} min. Lock in!`);
      break;
    case "start_focus": {
      // "I'm back" by text: pick the paused block up where it left off (the camera comes back on refresh).
      const back = pl.resume ? await get("breakResume") : null;
      if (back?.task) { pl.task = back.task; pl.duration = back.minutesLeft; }
      await commandEvent("session_started", { task: pl.task, duration: pl.duration });
      await set({ lastTransition: null });
      notify("bodi-cmd", "Focus started", `${pl.task} · ${pl.duration} min.`);
      break;
    }
    case "start_break":
      await commandEvent("break_started", { duration: pl.duration ?? 5 });
      notify("bodi-cmd", "Break time", `${pl.duration ?? 5} minutes. Stretch, water, walk.`);
      break;
    case "stop_focus":
      await commandEvent("session_stopped", {});
      break;
    case "agent_task":
      return agentTask(String(pl.text || ""), { source: c.source || "web", commandId: c.id });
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
    const back = await get("breakResume");
    if (back?.task) {
      await postEvent("session_started", { task: back.task, duration: back.minutesLeft });
      notify("bodi-timer", "Break's over", `Back to “${back.task}”? ${back.minutesLeft} minutes on the clock${back.visionWasOn ? ", Bodi Vision is back on" : ""}.`);
    } else {
      await postEvent("break_ended", {});
      notify("bodi-timer", "Break's over", "Session complete. Start another block from the Bodi popup when you're ready.");
    }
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
  const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
  if (activeTab?.url && judgePage({ host: hostOf(activeTab.url) }).verdict === "on_task") {
    await rememberWorkTab(activeTab, s.sessionId);
  }
  let plan = null;
  if (workspace) {
    try {
      const r = await planFocus(s.token, `Start ${task} for ${duration} minutes`);
      if (r?.ok && r.command?.type === "setup_workspace") {
        const pl = r.command.payload;
        for (const u of (pl.urls || []).slice(0, 3)) {
          if (/^https:\/\//.test(u)) {
            const tab = await chrome.tabs.create({ url: u, active: false });
            await rememberWorkTab({ ...tab, url: u }, s.sessionId);
          }
        }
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

// ---------- Bodi agent: do what the user asked, with Chrome tools ----------
// Requests arrive from the popup, the website's control box or a text message (as agent_task commands).
// Only the Bodi origin can host the inline approval. Never send tab titles to
// third-party pages. On other sites use a Chrome notification, never a window.
const approvals = new Map();
chrome.notifications.onButtonClicked.addListener((id, index) => approvals.get(id)?.(index === 1));
chrome.notifications.onClosed.addListener(id => approvals.get(id)?.(false));
async function confirmAction(text, secs = 60) {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tab?.id && tab.url && new URL(tab.url).origin === SITE_URL) {
    try {
      const result = await chrome.tabs.sendMessage(tab.id, { type: "bodi:approval", text, secs }, { frameId: 0 });
      return result?.approved === true;
    } catch { /* A navigation or a browser-owned tab can disconnect the bridge. */ }
  }
  const id = "bodi-approval-" + crypto.randomUUID();
  return new Promise(resolve => {
    const finish = approved => {
      if (!approvals.delete(id)) return;
      clearTimeout(timer);
      chrome.notifications.clear(id).catch(() => {});
      resolve(approved);
    };
    const timer = setTimeout(() => finish(false), secs * 1000);
    approvals.set(id, finish);
    chrome.notifications.create(id, {
      type: "basic", iconUrl: chrome.runtime.getURL("icons/icon128.png"),
      title: "Bodi · Close tabs?", message: text.slice(0, 300),
      buttons: [{ title: "Keep open" }, { title: "Close tabs" }], requireInteraction: true,
    }).catch(() => finish(false));
  });
}

const agentToolDeps = {
  postEvent, notify, refreshSession, pairing, confirm: confirmAction,
  savePairing: async (patch) => set({ pairing: { ...(await pairing()), ...patch } }),
};

let agentChain = Promise.resolve();
/** Run one request through the agent (one at a time) and report the reply. */
function agentTask(text, { source, commandId = null, conversation, fromSession }) {
  const run = async () => {
    const p = await pairing();
    if (!p || (fromSession && p.sessionId !== fromSession)) throw new Error("Connect Bodi to your dashboard first.");
    const goal = text.replace(/\s+/g, " ").trim().slice(0, 1000);
    if (!goal) throw new Error("empty request");
    const state = { goal, source, status: "running", steps: [], reply: null, at: new Date().toISOString() };
    await set({ agentRun: state });
    let r;
    try {
      r = await runAgent(goal, { token: p.token, tools: makeTools(agentToolDeps), source, commandId, conversation, onUpdate: (u) => set({ agentRun: { ...state, ...u } }) });
    } catch (e) {
      await set({ agentRun: { ...state, status: "error", reply: e?.status === 0 ? "Couldn't reach Bodi. Check your connection." : `Something went wrong (${e?.code || e?.message || "error"}).` } });
      await authFailed(e);
      throw e;
    }
    await set({ agentRun: { ...state, status: "done", steps: r.steps, reply: r.reply, engine: r.engine, simulated: r.simulated, fallbackDetail: r.fallbackDetail || null } });
    if (source !== "popup") notify("bodi-agent", "Bodi", r.reply.slice(0, 180));
    const report = { reply: r.reply, goal, steps: r.steps.length, engine: r.engine, source, commandId };
    if (commandId) return report;
    try { await api.agentReply(p.token, report); } catch { /* popup still displays its own result */ }
    return r;
  };
  const next = agentChain.then(run, run);
  agentChain = next.catch(() => {});
  return next;
}

// ---------- context-aware sites ----------
// Pages report what they're about and how they're used (content/context.js); lib/context.js
// judges them against the task; unclear ones can go to the backend AI (lib/ai.js).
function hostOf(url) { try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? domainOf(u.hostname) : null; } catch { return null; } }
const tabPages = new Map(); // tabId → [{ key, at }]
const lastJudgement = new Map(); // tabId → judgement shown in the popup

async function sessionAllow(sessionId) {
  const a = (await get("sessionAllow")) || {};
  return a.sessionId === sessionId ? a : { sessionId, pages: [], domains: [] };
}

// Instant block for the user's always-block list (before the page even loads).
async function checkTab(tab) {
  if (!tab?.url) return;
  const host = hostOf(tab.url);
  if (!host) return;
  const p = await pairing();
  if (!p || p.session?.status !== "active") return;
  const listed = matchList(host, (await get("alwaysBlock")) || []);
  if (listed && ((await get("siteMode")) || "block") === "block") {
    await offTask(tab, { host, path: "", url: tab.url }, { verdict: "off_task", reasons: [`${listed} is on your always-block list`], source: "you" }, p);
  }
}
chrome.tabs.onUpdated.addListener((_id, info, tab) => { if (info.url) checkTab(tab); });
chrome.tabs.onRemoved.addListener((id) => { tabPages.delete(id); lastJudgement.delete(id); });

function behaviourHistory(tabId, key) {
  const now = Date.now();
  const list = (tabPages.get(tabId) || []).filter((x) => now - x.at < 3 * 60_000);
  if (!list.length || list[list.length - 1].key !== key) list.push({ key, at: now });
  tabPages.set(tabId, list);
  let short = 0;
  for (let i = 0; i + 1 < list.length; i++) if (list[i + 1].at - list[i].at < 45_000) short++;
  return { pagesLast3Min: list.length, shortDwellsLast3Min: short };
}

async function rememberWorkTab(tab, sessionId) {
  if (!tab?.id || !/^https?:\/\//.test(tab.url || "")) return;
  const previous = await get("workTabs");
  const work = previous?.sessionId === sessionId ? previous.tabs : [];
  if (work[0]?.id === tab.id && work[0]?.url === tab.url) return;
  await set({ workTabs: { sessionId, tabs: [{ id: tab.id, url: tab.url }, ...work.filter(item => item.id !== tab.id)].slice(0, 12) } });
}

async function offTask(tab, page, j, p) {
  const domain = page.host;
  const last = (await get("lastDistraction")) || {};
  if (Date.now() - (last[domain] || 0) >= DISTRACTION_COOLDOWN_MS) {
    last[domain] = Date.now(); await set({ lastDistraction: last });
    postEvent("browser_distraction", { domain }); // domain only, never the page
  }
  if (((await get("siteMode")) || "block") === "block") {
    // Reasons and the return URL stay inside this browser (extension page query string).
    const q = new URLSearchParams({ d: domain, r: JSON.stringify(j.reasons || []).slice(0, 600), u: (page.url || "").slice(0, 500), k: page.path || "" });
    chrome.tabs.update(tab.id, { url: chrome.runtime.getURL(`${BLOCKED_PAGE}?${q}`) });
    return null;
  }
  return "nudge";
}

async function contextPage(msg, sender) {
  const tab = sender.tab;
  const p = await pairing();
  const ses = p?.session;
  if (!tab || !ses || ses.status !== "active") return { active: false };
  const page = { ...msg.page, url: tab.url };
  if (!page.host) return { active: true };
  const allow = await sessionAllow(ses.id);
  const pageKey = `${page.host}${page.path || ""}`;
  if (allow.pages.includes(pageKey) || matchList(page.host, allow.domains)) {
    lastJudgement.set(tab.id, { verdict: "on_task", reasons: ["You said this is for your task"], page });
    if (tab.active) await rememberWorkTab(tab, ses.id);
    return { active: true };
  }
  const hist = behaviourHistory(tab.id, pageKey);
  const ctx = { task: ses.task, outline: p.plan?.outline || [], alwaysAllow: (await get("alwaysAllow")) || [], alwaysBlock: (await get("alwaysBlock")) || [] };
  let j = judgePage(page, { ...msg.behaviour, ...hist }, ctx);
  if (j.verdict === "unsure" && (await get("smartAI")) !== false) {
    const ai = await judgePageAI(p.webToken || p.token, { task: ses.task, page: { host: page.host, kind: page.kind, title: page.title, query: page.query, channel: page.channel }, behaviour: { dwellSec: msg.behaviour?.dwellSec, scrollScreensPerMin: msg.behaviour?.scrollScreensPerMin }, rules: j });
    if (ai) j = { ...j, verdict: ai.verdict, reasons: ai.reason ? [ai.reason, ...j.reasons].slice(0, 4) : j.reasons, source: "ai" };
  }
  lastJudgement.set(tab.id, { ...j, page: { host: page.host, title: page.title, kind: page.kind } });
  const base = { active: true, verdict: j.verdict, reasons: j.reasons, task: ses.task };
  if (j.verdict === "on_task" && tab.active) await rememberWorkTab(tab, ses.id);
  if (j.verdict === "off_task") return { ...base, show: await offTask(tab, page, j, p) };
  if (j.verdict === "unsure" && (msg.behaviour?.dwellSec || 0) >= 8) return { ...base, show: "ask" };
  return base;
}

async function allowContext({ host, path, scope }) {
  const p = await pairing();
  if (!p?.session) return false;
  const a = await sessionAllow(p.session.id);
  if (scope === "site") a.domains = [...new Set([...a.domains, domainOf(host)])];
  else a.pages = [...new Set([...a.pages, `${domainOf(host)}${path || ""}`])].slice(-200);
  await set({ sessionAllow: a });
  return true;
}

// ---------- notifications ----------
function notify(id, title, message) {
  chrome.notifications.create(`${id}-${Date.now()}`, { type: "basic", iconUrl: chrome.runtime.getURL("icons/icon128.png"), title, message, priority: 0 });
}
chrome.notifications.onClicked.addListener((id) => {
  if (id.startsWith("bodi-vision")) openVision();
  chrome.notifications.clear(id);
});

// ---------- Bodi Vision bridge ----------
// Vision and Focus Studio each get their own tab, opened next to the tab you were on, so
// they never replace your work. An existing tab is reused rather than duplicated.
const isMainTab = tab => tab.url && !new URL(tab.url).searchParams.has("setup");
const STUDIO_PAGE = "studio/studio.html";
async function openOwnTab(path, opener) {
  const url = chrome.runtime.getURL(path);
  const existing = (await chrome.tabs.query({ url: `${url}*` })).find(isMainTab);
  if (existing) {
    await chrome.tabs.update(existing.id, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
    return existing;
  }
  const [from] = opener ? [opener] : await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const where = from && from.windowId !== undefined ? { windowId: from.windowId, index: from.index + 1, openerTabId: from.id } : {};
  return chrome.tabs.create({ url, active: true, ...where }).catch(() => chrome.tabs.create({ url, active: true }));
}
const openVision = (opener) => openOwnTab(VISION_PAGE, opener);
const openStudio = (opener) => openOwnTab(STUDIO_PAGE, opener);

async function visionTrigger(msg) {
  const ses = (await pairing())?.session;
  if (ses && ses.status !== "active") return { ok: false, reason: `session is ${ses.status}`, type: msg.kind === "drift" ? "attention_drift" : "phone_detected" };
  const settings = msg.settings || {};
  const confidence = Math.min(1, Math.max(0, Number(msg.confidence) || 0));
  const duration = Math.min(3600, Math.max(0, Math.round(Number(msg.duration) || 0)));
  const type = msg.kind === "drift" ? "attention_drift" : "phone_detected";
  if (settings.notify !== false) notify("bodi-vision", "Quick check-in from Bodi",
    type === "attention_drift" ? "Ready to get back to your task?" : "Phone down? Ready to get back to your task?");
  let sent = { ok: false, reason: "events_off" };
  if (settings.sendEvents !== false) sent = await postEvent(type, { confidence, duration });
  if (sent.ok) sent = { ...sent, ...(await reminderOutcome(sent.eventId)) };
  const log = (await get("visionLog")) || [];
  log.unshift({ at: new Date().toISOString(), type, confidence, duration, sent: sent.ok, reason: sent.reason || null, text: sent.text || null });
  await set({ visionLog: log.slice(0, 30) });
  return { ...sent, type };
}

// After the server accepts a Vision event, read the session back to see what happened to
// the text: sent, failed, simulated (no phone / messaging off), or held back (cooldown, cap, not active).
async function reminderOutcome(eventId) {
  const p = await pairing();
  if (!p) return {};
  try {
    const r = await api.session(p.token);
    const status = r.session?.status;
    // Events come newest first; a reminder this event caused sits above it in the list.
    const events = r.events || [];
    const at = events.findIndex((e) => e.eventId === eventId);
    const rem = at > 0 ? events.slice(0, at).reverse().find((e) => e.type === "reminder") : null;
    if (rem) return { text: rem.data?.delivery || "unknown", detail: rem.data?.reason || rem.data?.error || null };
    if (status && status !== "active") return { text: "held", detail: `session is ${status}` };
    return { text: "held", detail: "cooldown or reminder limit" };
  } catch { return {}; }
}

// ---------- floating pet ----------
let petRequest = null;
let petSync = null, lastPetSync = 0;

async function petChat(sessionId) {
  if (!sessionId) return [];
  const { petChat } = await chrome.storage.session.get("petChat");
  return petChat?.sessionId === sessionId ? petChat.messages : [];
}

async function petState(sender) {
  if (!petPage(sender)) throw new Error("Pet is only available in a browser tab.");
  if ((await get("petEnabled")) === false) return { enabled: false };
  let p = await pairing();
  // All open windows share one remote refresh. Timer ticks themselves draw locally.
  if (p && Date.now() - lastPetSync >= 4000) {
    lastPetSync = Date.now();
    petSync ||= refreshSession().finally(() => { petSync = null; });
  }
  if (petSync) {
    await petSync;
    p = await pairing();
  }
  return {
    enabled: true, paired: !!p, session: p?.session ?? null,
    messages: await petChat(p?.sessionId), busy: !!p && petRequest === p.sessionId,
  };
}

function petPage(sender) {
  return !!sender.tab && !sender.tab.incognito && sender.frameId === 0 && !!hostOf(sender.url);
}

async function askPet(text, sender) {
  if (!petPage(sender) || (await get("petEnabled")) === false) throw new Error("Open the floating pet to chat.");
  text = typeof text === "string" ? text.trim().slice(0, 500) : "";
  if (!text) throw new Error("Enter a message first.");
  const p = await pairing();
  if (!p) throw new Error("Connect Bodi to your dashboard first.");
  if (petRequest) throw new Error("Bodi is still working on the last request.");

  petRequest = p.sessionId;
  try {
    const conversation = await petChat(p.sessionId);
    const messages = [...conversation, { from: "them", text }].slice(-16);
    await chrome.storage.session.set({ petChat: { sessionId: p.sessionId, messages } });
    let reply;
    try {
      const result = await agentTask(text, { source: "popup", conversation: conversation.slice(-8), fromSession: p.sessionId });
      reply = result.reply;
    } catch {
      reply = "I couldn’t complete that request. Check your Bodi connection and try again.";
    }
    if ((await pairing())?.token === p.token) {
      await chrome.storage.session.set({
        petChat: { sessionId: p.sessionId, messages: [...messages, { from: "bodi", text: reply }].slice(-16) },
      });
    }
  } finally { petRequest = null; }
}

// ---------- messages from popup and Bodi Vision ----------
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  const handlers = {
    // From a web page (the site bridge), only Bodi's own site may pair this browser.
    "pair": () => {
      const from = sender.url ? new URL(sender.url).origin : "";
      if (from && from !== location.origin && from !== SITE_URL) return Promise.reject(new Error("pairing is only allowed from the Bodi site"));
      return pair(msg.code);
    },
    "unpair": () => unpair(),
    "state": async () => ({ pairing: await pairing(), siteMode: (await get("siteMode")) || "block", visionActive: !!(await get("visionActive")), visionState: (await get("visionState")) || "inactive", agentRun: (await get("agentRun")) || null, petEnabled: (await get("petEnabled")) !== false, siteUrl: SITE_URL }),
    "refresh": async () => { await tick(); return { pairing: await pairing() }; },
    "sync-session": async () => {
      if (!sender.url || new URL(sender.url).origin !== SITE_URL) return false;
      // Read the authoritative server state independently of the agent queue.
      await refreshSession();
      return true;
    },
    "poll-now": async () => {
      // Only Bodi's own site may ask; it can't choose what runs, only that the queue is read now.
      const from = sender.url ? new URL(sender.url).origin : "";
      if (sender.tab && from !== SITE_URL && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(from)) throw new Error("not allowed");
      watchForCommands();
      return pollCommands();
    },
    "open-vision": () => openVision(sender.tab).then(() => true),
    "open-studio": () => openStudio(sender.tab).then(() => true),
    "vision:status": async () => {
      const was = !!(await get("visionActive"));
      await set({ visionActive: !!msg.active, visionState: msg.state || (msg.active ? "monitoring" : "inactive") });
      if (was !== !!msg.active) await heartbeat();
      return true;
    },
    "vision:trigger": () => visionTrigger(msg),
    "start-session": () => startSession(msg),
    "connect-phone": async () => {
      const p = await pairing();
      if (!p) throw new Error("Start or pair a session first.");
      const { channel } = msg;
      if (channel !== undefined && channel !== "messages" && channel !== "whatsapp") throw new Error("Choose iMessage or WhatsApp.");
      const { code } = await api.phoneInvite(p.token, channel);
      watchForPhone();
      const setup = new URL("/connect?scan=1", SITE_URL);
      if (channel) setup.searchParams.set("channel", channel);
      setup.hash = code;
      await chrome.tabs.create({ url: setup.href });
      return true;
    },
    "disconnect-phone": async () => {
      const p = await pairing();
      if (!p) throw new Error("Start or pair a session first.");
      await api.disconnectPhone(p.token);
      await refreshSession();
      return true;
    },
    "context:page": () => contextPage(msg, sender),
    "context:allow": () => allowContext(msg),
    "context:back": async () => {
      if (!sender.tab || sender.frameId !== 0 || sender.url !== sender.tab.url) return false;
      const p = await pairing();
      if (p?.session?.status !== "active") return false;
      const work = await get("workTabs");
      return returnToWork(chrome, sender.tab, work?.sessionId === p.session.id ? work.tabs : []);
    },
    "context:why": async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return tab ? lastJudgement.get(tab.id) || null : null;
    },
    "pet:state": () => petState(sender),
    "pet:ask": () => askPet(msg.text, sender),
    "pet:connect": () => {
      if (!petPage(sender)) throw new Error("Open the floating pet to connect.");
      return chrome.tabs.create({ url: new URL("/onboarding", SITE_URL).href }).then(() => true);
    },
    "pet:visibility": async () => {
      const extensionPage = sender.url?.startsWith(chrome.runtime.getURL(""));
      if (!extensionPage && !(petPage(sender) && msg.enabled === false)) throw new Error("Open Bodi’s extension menu to show the pet.");
      await set({ petEnabled: msg.enabled === true });
      for (const tab of await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] })) {
        if (tab.id) void chrome.tabs.sendMessage(tab.id, { type: "pet:visibility-changed", enabled: msg.enabled === true }, { frameId: 0 }).catch(() => {});
      }
    },
    "agent:run": () => agentTask(String(msg.text || ""), { source: "popup" }),
    "session-event": () => postEvent(msg.eventType, msg.data || {}).then(async (r) => { await refreshSession(); return r; }),
  };
  const h = handlers[msg?.type];
  if (!h) return false;
  Promise.resolve().then(h).then((data) => reply({ ok: true, data }), (error) => {
    const failure = { ok: false, error: error?.code || String(error?.message || error), message: error?.message };
    if ((msg.type === "start-session" || msg.type === "pair") && error instanceof ApiError && error.request) {
      failure.request = { ...error.request, status: error.status };
      console.warn("[Bodi] Session setup request failed", failure.request);
    }
    reply(failure);
  });
  return true;
});

// Vision tab closed: monitoring stops with it.
chrome.tabs.onRemoved.addListener(async () => {
  if (!(await get("visionActive"))) return;
  const url = chrome.runtime.getURL(VISION_PAGE);
  const tabs = await chrome.tabs.query({ url: `${url}*` });
  if (!tabs.some(isMainTab)) { await set({ visionActive: false, visionState: "inactive" }); heartbeat(); }
});
