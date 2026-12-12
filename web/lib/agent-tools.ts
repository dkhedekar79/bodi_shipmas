// Pure, client-safe catalogue of the Chrome actions the Bodi agent can ask the paired extension to run,
// with argument validation and a deterministic rule-based agent used when no model is configured.
// The extension (extension/lib/tools.js) implements the same names and re-validates everything.
import { rulePlan } from "./planner";

export const MAX_AGENT_STEPS = 12;          // tool calls executed per request, all turns together
export const MAX_ACTIONS_PER_TURN = 6;

export interface AgentAction { id: string; name: string; args: Record<string, unknown>; confirm: boolean; rejected?: string; }
export interface AgentStep { id: string; name: string; args: Record<string, unknown>; result: unknown; }
export type AgentTurn =
  | { done: false; actions: AgentAction[]; note?: string }
  | { done: true; reply: string };

type Schema = { type: "object"; properties: Record<string, unknown>; required?: string[] };
interface ToolDef { name: string; description: string; parameters: Schema; confirm?: boolean; }

const S = (type: string, description: string, extra: Record<string, unknown> = {}) => ({ type, description, ...extra });
const obj = (properties: Record<string, unknown> = {}, required: string[] = []): Schema => ({ type: "object", properties, ...(required.length ? { required } : {}) });
const tabIds = S("array", "Tab ids from list_tabs", { items: { type: "integer" }, maxItems: 30 });
const COLORS = ["grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange"];
const SEARCH_SITES = ["google", "youtube", "scholar", "wikipedia", "maps", "images", "news", "github", "stackoverflow", "amazon"];
const DOC_KINDS = ["doc", "sheet", "slides", "form", "drawing"];

export const TOOLS: ToolDef[] = [
  { name: "get_current_tab", description: "Get the id, title and URL of the tab the user is looking at.", parameters: obj() },
  { name: "list_tabs", description: "List open tabs (id, title, host, active, audible, pinned, group). Optionally filter by text in the title or URL.", parameters: obj({ query: S("string", "Optional filter text") }) },
  { name: "read_page", description: "Read what a tab is about: title, URL, main heading, description, search query, video channel. Defaults to the current tab.", parameters: obj({ tabId: S("integer", "Tab id; omit for the current tab") }) },
  { name: "get_focus_status", description: "Get the user's current Bodi focus session: task, status, minutes left, block and allow lists.", parameters: obj() },
  { name: "open_url", description: "Open a web page in a new tab.", parameters: obj({ url: S("string", "Full https:// URL"), background: S("boolean", "Open without switching to it") }, ["url"]) },
  { name: "web_search", description: "Search the web and open the results in a new tab.", parameters: obj({ query: S("string", "What to search for"), site: S("string", "Where to search", { enum: SEARCH_SITES }) }, ["query"]) },
  { name: "new_document", description: "Create a new blank Google Doc, Sheet, Slides deck, Form or Drawing in a new tab.", parameters: obj({ kind: S("string", "Type of document", { enum: DOC_KINDS }) }, ["kind"]) },
  { name: "focus_tab", description: "Switch to a tab and bring its window to the front.", parameters: obj({ tabId: S("integer", "Tab id") }, ["tabId"]) },
  { name: "group_tabs", description: "Put tabs into a named, coloured tab group.", parameters: obj({ tabIds, title: S("string", "Group name"), color: S("string", "Group colour", { enum: COLORS }) }, ["tabIds", "title"]) },
  { name: "ungroup_tabs", description: "Remove tabs from their groups.", parameters: obj({ tabIds }, ["tabIds"]) },
  { name: "pin_tabs", description: "Pin or unpin tabs.", parameters: obj({ tabIds, pinned: S("boolean", "true to pin, false to unpin") }, ["tabIds"]) },
  { name: "mute_tabs", description: "Mute or unmute tabs. Use all_audible to target every tab playing sound.", parameters: obj({ tabIds, all_audible: S("boolean", "Target every audible tab"), muted: S("boolean", "true to mute, false to unmute") }) },
  { name: "close_tabs", description: "Close tabs. The user is asked to confirm on their laptop first; closed tabs can be restored with Ctrl+Shift+T.", parameters: obj({ tabIds }, ["tabIds"]), confirm: true },
  { name: "reload_tab", description: "Reload a tab.", parameters: obj({ tabId: S("integer", "Tab id") }, ["tabId"]) },
  { name: "new_window", description: "Open a new browser window with up to 6 URLs, e.g. a clean workspace.", parameters: obj({ urls: S("array", "https:// URLs", { items: { type: "string" }, maxItems: 6 }) }, ["urls"]) },
  { name: "start_focus", description: "Start a Bodi focus timer for a task.", parameters: obj({ task: S("string", "What the user is working on"), duration: S("integer", "Minutes, 1-90") }, ["task", "duration"]) },
  { name: "start_break", description: "Start a break timer.", parameters: obj({ duration: S("integer", "Minutes, 1-30") }) },
  { name: "stop_focus", description: "Stop the current focus session.", parameters: obj() },
  { name: "set_outline", description: "Show a short checklist / plan of steps in the Bodi popup.", parameters: obj({ items: S("array", "Up to 8 short steps", { items: { type: "string" }, maxItems: 8 }) }, ["items"]) },
  { name: "block_site", description: "Add a site to the user's always-block list so Bodi blocks it during focus.", parameters: obj({ domain: S("string", "e.g. youtube.com") }, ["domain"]) },
  { name: "unblock_site", description: "Remove a site from the always-block list.", parameters: obj({ domain: S("string", "e.g. youtube.com") }, ["domain"]) },
  { name: "allow_site", description: "Add a site to the always-allow list so Bodi never blocks it.", parameters: obj({ domain: S("string", "e.g. wikipedia.org") }, ["domain"]) },
  { name: "set_reminder", description: "Show a desktop reminder after some minutes.", parameters: obj({ minutes: S("integer", "1-720"), message: S("string", "Reminder text") }, ["minutes", "message"]) },
  { name: "notify", description: "Show a desktop notification right now.", parameters: obj({ title: S("string", "Title"), message: S("string", "Body") }, ["message"]) },
  { name: "add_bookmark", description: "Bookmark a page (defaults to the current tab).", parameters: obj({ url: S("string", "https:// URL; omit for the current tab"), title: S("string", "Bookmark title") }) },
];

export const TOOL_NAMES = new Set(TOOLS.map((t) => t.name));
export const CONFIRM_TOOLS = new Set(TOOLS.filter((t) => t.confirm).map((t) => t.name));

/** OpenAI-compatible tool list for chat/completions. */
export const openAiTools = () => TOOLS.map((t) => ({ type: "function" as const, function: { name: t.name, description: t.description, parameters: t.parameters } }));

const clean = (s: unknown, max: number) =>
  typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

export function safeUrl(u: unknown): string | null {
  if (typeof u !== "string" || u.length > 2000) return null;
  let s = u.trim();
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = "https://" + s;
  try {
    const url = new URL(s);
    if (!(url.protocol === "https:" || url.protocol === "http:") || url.username || url.password) return null;
    if (!/\./.test(url.hostname) && url.hostname !== "localhost") return null;
    return url.toString();
  } catch { return null; }
}

export function cleanDomain(d: unknown): string | null {
  let s = clean(d, 253).toLowerCase();
  if (!s) return null;
  try { if (/^[a-z]+:\/\//.test(s) || s.includes("/")) s = new URL(/^[a-z]+:\/\//.test(s) ? s : "https://" + s).hostname; } catch { return null; }
  s = s.replace(/^www\./, "");
  return /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(s) ? s : null;
}

const int = (v: unknown, lo: number, hi: number, name: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < lo || n > hi) throw `${name} must be an integer ${lo}-${hi}`;
  return n;
};
const ids = (v: unknown) => {
  if (!Array.isArray(v) || !v.length) throw "tabIds must be a non-empty list";
  return v.slice(0, 30).map((x) => int(x, 0, 2 ** 31, "tab id"));
};

/** Validate and normalise one tool call. Throws a string on failure. */
export function validateToolArgs(name: string, raw: unknown): Record<string, unknown> {
  if (!TOOL_NAMES.has(name)) throw `unknown tool ${name}`;
  const a = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  switch (name) {
    case "get_current_tab": case "get_focus_status": case "stop_focus": return {};
    case "list_tabs": return a.query ? { query: clean(a.query, 100) } : {};
    case "read_page": return a.tabId === undefined || a.tabId === null ? {} : { tabId: int(a.tabId, 0, 2 ** 31, "tabId") };
    case "open_url": { const url = safeUrl(a.url); if (!url) throw "url must be an http(s) web address"; return { url, background: a.background === true }; }
    case "web_search": {
      const query = clean(a.query, 300); if (!query) throw "query required";
      const site = SEARCH_SITES.includes(String(a.site)) ? String(a.site) : "google";
      return { query, site };
    }
    case "new_document": { const kind = DOC_KINDS.includes(String(a.kind)) ? String(a.kind) : "doc"; return { kind }; }
    case "focus_tab": case "reload_tab": return { tabId: int(a.tabId, 0, 2 ** 31, "tabId") };
    case "group_tabs": {
      const title = clean(a.title, 40) || "Bodi";
      return { tabIds: ids(a.tabIds), title, color: COLORS.includes(String(a.color)) ? String(a.color) : "blue" };
    }
    case "ungroup_tabs": case "close_tabs": return { tabIds: ids(a.tabIds) };
    case "pin_tabs": return { tabIds: ids(a.tabIds), pinned: a.pinned !== false };
    case "mute_tabs": {
      const muted = a.muted !== false;
      if (a.all_audible === true || !Array.isArray(a.tabIds) || !a.tabIds.length) return { all_audible: true, muted };
      return { tabIds: ids(a.tabIds), muted };
    }
    case "new_window": {
      const urls = (Array.isArray(a.urls) ? a.urls : []).slice(0, 6).map(safeUrl);
      if (!urls.length || urls.some((u) => !u)) throw "urls must be 1-6 http(s) web addresses";
      return { urls };
    }
    case "start_focus": { const task = clean(a.task, 200); if (!task) throw "task required"; return { task, duration: int(a.duration ?? 25, 1, 90, "duration") }; }
    case "start_break": return { duration: int(a.duration ?? 5, 1, 30, "duration") };
    case "set_outline": {
      const items = (Array.isArray(a.items) ? a.items : []).slice(0, 8).map((x) => clean(x, 80)).filter(Boolean);
      if (!items.length) throw "items required"; return { items };
    }
    case "block_site": case "unblock_site": case "allow_site": { const domain = cleanDomain(a.domain); if (!domain) throw "domain must look like example.com"; return { domain }; }
    case "set_reminder": { const message = clean(a.message, 200); if (!message) throw "message required"; return { minutes: int(a.minutes, 1, 720, "minutes"), message }; }
    case "notify": { const message = clean(a.message, 200); if (!message) throw "message required"; return { title: clean(a.title, 60) || "Bodi", message }; }
    case "add_bookmark": {
      const out: Record<string, unknown> = {};
      if (a.url !== undefined && a.url !== null && a.url !== "") { const url = safeUrl(a.url); if (!url) throw "url must be an http(s) web address"; out.url = url; }
      if (a.title) out.title = clean(a.title, 120);
      return out;
    }
  }
  throw `unknown tool ${name}`;
}

/** Validate a model's tool call into an action; invalid ones are kept with a reason so the model sees the error. */
export function toAction(id: string, name: string, rawArgs: unknown): AgentAction {
  let args: unknown = rawArgs;
  if (typeof rawArgs === "string") { try { args = rawArgs.trim() ? JSON.parse(rawArgs) : {}; } catch { return { id, name, args: {}, confirm: false, rejected: "arguments were not valid JSON" }; } }
  try { return { id, name, args: validateToolArgs(name, args), confirm: CONFIRM_TOOLS.has(name) }; }
  catch (e) { return { id, name, args: {}, confirm: false, rejected: String(e) }; }
}

/** Validate the client-held transcript of executed steps. */
export function parseSteps(v: unknown): AgentStep[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, MAX_AGENT_STEPS + MAX_ACTIONS_PER_TURN).flatMap((s, i) => {
    if (!s || typeof s !== "object") return [];
    const o = s as Record<string, unknown>;
    const name = typeof o.name === "string" && TOOL_NAMES.has(o.name) ? o.name : null;
    if (!name) return [];
    const id = typeof o.id === "string" && /^[\w-]{1,64}$/.test(o.id) ? o.id : `call_${i}`;
    const args = o.args && typeof o.args === "object" && !Array.isArray(o.args) ? (o.args as Record<string, unknown>) : {};
    return [{ id, name, args, result: o.result ?? null }];
  });
}

export function resultText(r: unknown, max = 1500): string {
  let s: string;
  try { s = typeof r === "string" ? r : JSON.stringify(r ?? null); } catch { s = String(r); }
  return s.length > max ? s.slice(0, max) + "…" : s;
}

/** Plain-language recap of what was done, from the extension's per-step summaries. */
export function summarise(steps: AgentStep[]): string {
  const lines = steps.flatMap((s) => {
    const r = (s.result && typeof s.result === "object" ? s.result : {}) as { ok?: boolean; summary?: string; error?: string };
    if (/^(get_|list_|read_)/.test(s.name)) return [];
    if (r.ok === false) return [`Couldn't ${s.name.replace(/_/g, " ")}: ${r.error || "failed"}.`];
    return r.summary ? [r.summary] : [];
  });
  return lines.length ? lines.join(" ").slice(0, 600) : "Nothing needed changing.";
}

// ---------------- rule-based agent (no model) ----------------
const SITES: Record<string, string> = {
  gmail: "https://mail.google.com", email: "https://mail.google.com", "google calendar": "https://calendar.google.com", calendar: "https://calendar.google.com",
  "google drive": "https://drive.google.com", drive: "https://drive.google.com", youtube: "https://www.youtube.com", notion: "https://www.notion.so",
  github: "https://github.com", chatgpt: "https://chatgpt.com", claude: "https://claude.ai", spotify: "https://open.spotify.com", wikipedia: "https://en.wikipedia.org",
  "google classroom": "https://classroom.google.com", classroom: "https://classroom.google.com", "khan academy": "https://www.khanacademy.org", figma: "https://www.figma.com",
  slack: "https://app.slack.com", linkedin: "https://www.linkedin.com", "google scholar": "https://scholar.google.com", scholar: "https://scholar.google.com",
  maps: "https://maps.google.com", "google maps": "https://maps.google.com", whatsapp: "https://web.whatsapp.com", outlook: "https://outlook.live.com",
};
const DISTRACTING = ["youtube.com", "tiktok.com", "instagram.com", "reddit.com", "x.com", "twitter.com", "facebook.com", "netflix.com", "twitch.tv", "primevideo.com", "disneyplus.com", "9gag.com", "snapchat.com", "pinterest.com"];
const siteDomain = (w: string) => { const s = SITES[w.toLowerCase().trim()]; return s ? new URL(s).hostname.replace(/^www\./, "") : cleanDomain(/\./.test(w) ? w : `${w}.com`); };

type Planned = { name: string; args: Record<string, unknown>; needsTabs?: (tabs: TabInfo[], current: TabInfo | null) => { name: string; args: Record<string, unknown> }[] };
interface TabInfo { id: number; title?: string; host?: string; url?: string; audible?: boolean; active?: boolean; }

function clauses(goal: string): string[] {
  return goal.split(/\s*(?:,|;|\band then\b|\bthen\b|\band also\b|\balso\b|\band\b(?=\s+(?:open|search|look|google|close|mute|unmute|block|unblock|allow|start|stop|group|pin|remind|bookmark|make|create|new|set|give|take|find)\b))\s*/i).map((c) => c.trim()).filter(Boolean);
}

function planClause(c: string, ctxTask?: string): Planned[] {
  const t = c.toLowerCase().replace(/[.!?]+$/, "").trim();
  let m: RegExpExecArray | null;
  const host = (tabs: TabInfo) => (tabs.host || "").toLowerCase();
  const matchHost = (d: string) => (tab: TabInfo) => host(tab) === d || host(tab).endsWith("." + d);
  if ((m = /\b(?:new|create|make|start|open)\b.*?\b(doc|document|sheet|spreadsheet|slides?|presentation|deck|form|drawing)\b/.exec(t))) {
    const k = m[1];
    const kind = /sheet|spreadsheet/.test(k) ? "sheet" : /slide|presentation|deck/.test(k) ? "slides" : k === "form" ? "form" : k === "drawing" ? "drawing" : "doc";
    return [{ name: "new_document", args: { kind } }];
  }
  if ((m = /^(?:please\s+)?(?:search(?: for)?|look up|google|find)\s+(.+?)(?:\s+on\s+(youtube|google scholar|scholar|wikipedia|maps|google maps|github|amazon|stack ?overflow|images|news))?$/.exec(t))) {
    const where = (m[2] || "google").replace("google ", "").replace(/\s/g, "");
    return [{ name: "web_search", args: { query: m[1], site: SEARCH_SITES.includes(where) ? where : "google" } }];
  }
  if ((m = /^(?:please\s+)?(?:open|go to|launch|pull up)\s+(?:up\s+)?(?:my\s+|the\s+)?(.+?)$/.exec(t))) {
    const what = m[1].replace(/\s+(?:tab|site|website|page)$/, "");
    const known = SITES[what];
    const url = known || (/\.[a-z]{2,}/.test(what) ? safeUrl(what) : null);
    if (url) return [{ name: "open_url", args: { url } }];
    return [{ name: "web_search", args: { query: what, site: "google" } }];
  }
  if ((m = /\b(close|shut)\b\s+(?:all\s+)?(?:my\s+|the\s+)?(.*?)\s*tabs?\b/.exec(t))) {
    const what = m[2].trim();
    return [{ name: "list_tabs", args: {}, needsTabs: (tabs) => {
      const pick = !what || /distract|social|fun|time.?wast/.test(what)
        ? tabs.filter((x) => !x.active && DISTRACTING.some((d) => matchHost(d)(x)))
        : /other|everything else|all but/.test(what) ? tabs.filter((x) => !x.active)
        : (() => { const d = siteDomain(what.split(/\s+/)[0]); return d ? tabs.filter(matchHost(d)) : []; })();
      return pick.length ? [{ name: "close_tabs", args: { tabIds: pick.map((x) => x.id) } }] : [];
    } }];
  }
  if (/\b(unmute|mute|silence|quiet)\b/.test(t)) {
    return [{ name: "mute_tabs", args: { all_audible: true, muted: !/\bunmute\b/.test(t) } }];
  }
  if ((m = /\bgroup\b\s+(?:all\s+)?(?:my\s+|the\s+)?(.*?)\s*tabs?(?:\s+(?:as|into|called|named)\s+(.+))?$/.exec(t))) {
    const what = m[1].trim(), title = (m[2] || what || ctxTask || "Focus").slice(0, 40);
    return [{ name: "list_tabs", args: {}, needsTabs: (tabs) => {
      const d = what && !/^(all|open|these|my)$/.test(what) ? siteDomain(what.split(/\s+/)[0]) : null;
      const pick = d ? tabs.filter(matchHost(d)) : tabs.filter((x) => !DISTRACTING.some((dd) => matchHost(dd)(x)));
      return pick.length ? [{ name: "group_tabs", args: { tabIds: pick.map((x) => x.id), title, color: "blue" } }] : [];
    } }];
  }
  if ((m = /\b(unblock|allow|whitelist|block)\b\s+(.+)$/.exec(t))) {
    const d = siteDomain(m[2].replace(/^(?:me from\s+)?/, "").split(/\s+/)[0]);
    if (d) return [{ name: m[1] === "block" ? "block_site" : m[1] === "unblock" ? "unblock_site" : "allow_site", args: { domain: d } }];
  }
  if ((m = /\bremind me\s+(?:in\s+)?(\d{1,3})\s*(min|mins|minutes|m|h|hr|hrs|hours?)\b\s*(?:to\s+)?(.*)$/.exec(t)) || (m = /\bremind me\s+to\s+(.+?)\s+in\s+(\d{1,3})\s*(min|mins|minutes|m|h|hr|hrs|hours?)\b/.exec(t))) {
    const [n, unit, msg] = /^\d/.test(m[1]) ? [m[1], m[2], m[3]] : [m[2], m[3], m[1]];
    const minutes = Math.min(720, Math.max(1, +n * (/^h/.test(unit) ? 60 : 1)));
    return [{ name: "set_reminder", args: { minutes, message: msg || "Time to check in." } }];
  }
  if (/\bbookmark\b/.test(t)) return [{ name: "add_bookmark", args: {} }];
  if (/\bpin\b/.test(t)) return [{ name: "get_current_tab", args: {}, needsTabs: (_tabs, cur) => (cur ? [{ name: "pin_tabs", args: { tabIds: [cur.id], pinned: true } }] : []) }];
  if (/\b(what|which)\b.*\b(tab|page|on)\b|\bstatus\b|\bhow long\b|\btime left\b/.test(t)) return [{ name: "get_focus_status", args: {} }];
  const p = rulePlan(c, ctxTask);
  if (p.ok) {
    const { type, payload } = p.command;
    if (type === "stop_focus") return [{ name: "stop_focus", args: {} }];
    if (type === "start_break") return [{ name: "start_break", args: { duration: payload.duration } }];
    const out: Planned[] = [{ name: "start_focus", args: { task: payload.task, duration: payload.duration } }];
    if (type === "setup_workspace") {
      if ((payload.urls as string[]).some((u) => u.includes("docs.new"))) out.push({ name: "new_document", args: { kind: "doc" } });
      for (const u of (payload.urls as string[]).filter((u) => !u.includes("docs.new"))) out.push({ name: "open_url", args: { url: u, background: true } });
      out.push({ name: "set_outline", args: { items: payload.outline } });
    }
    return out;
  }
  return [];
}

const key = (name: string, args: Record<string, unknown>) => {
  let norm: unknown = args;
  try { norm = validateToolArgs(name, args); } catch { /* compare raw */ }
  return `${name}:${JSON.stringify(norm)}`;
};

/** Deterministic agent: plans every clause, runs tab look-ups first, then the actions that depend on them. */
export function ruleAgentTurn(goal: string, steps: AgentStep[], ctxTask?: string): AgentTurn {
  const planned = clauses(goal).flatMap((c) => planClause(c, ctxTask));
  if (!planned.length) {
    return { done: true, reply: "I can open sites and searches, make new Google Docs/Sheets/Slides, group, pin, mute or close tabs, block or allow sites, set reminders and run focus timers. Try: open a new doc and block youtube." };
  }
  const done = new Set(steps.map((s) => key(s.name, s.args)));
  const tabsStep = [...steps].reverse().find((s) => s.name === "list_tabs");
  const curStep = [...steps].reverse().find((s) => s.name === "get_current_tab");
  const tabs = ((tabsStep?.result as { tabs?: TabInfo[] })?.tabs) || [];
  const cur = ((curStep?.result as { tab?: TabInfo })?.tab) || null;
  const next: { name: string; args: Record<string, unknown> }[] = [];
  for (const p of planned) {
    if (p.needsTabs) {
      const lookupDone = p.name === "list_tabs" ? !!tabsStep : !!curStep;
      if (!lookupDone) { next.push({ name: p.name, args: p.args }); continue; }
      next.push(...p.needsTabs(tabs, cur));
    } else next.push(p);
  }
  const todo = next.filter((a, i) => !done.has(key(a.name, a.args)) && next.findIndex((b) => key(b.name, b.args) === key(a.name, a.args)) === i);
  if (!todo.length || steps.length >= MAX_AGENT_STEPS) return { done: true, reply: summarise(steps) };
  const lookups = todo.filter((a) => a.name === "list_tabs" || a.name === "get_current_tab");
  const batch = (lookups.length ? lookups : todo).slice(0, MAX_ACTIONS_PER_TURN);
  return { done: false, actions: batch.map((a, i) => toAction(`rule_${steps.length + i}`, a.name, a.args)) };
}
