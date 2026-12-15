// Pure, client-safe catalogue of the Chrome actions the Bodi agent can ask the paired extension to run,
// with argument validation and a deterministic rule-based agent used when no model is configured.
// The extension (extension/lib/tools.js) implements the same names and re-validates everything.
import { rulePlan } from "./planner";

export const MAX_AGENT_STEPS = 30;          // tool calls executed per request, all turns together
export const MAX_ACTIONS_PER_TURN = 6;
export const MAX_REPLY_CHARS = 900;          // room for a few links, one per line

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
const background = S("boolean", "Open without switching to the new tab");
const pageTab = S("integer", "Tab id from a tool result; omit for the tab the user is looking at");
const COLORS = ["grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange"];
/** Models sometimes name the search words q, search, text or keywords instead of query. */
const searchWords = (a: Record<string, unknown>) => [a.query, a.q, a.search, a.search_query, a.text, a.keywords].find((v) => typeof v === "string" && v.trim()) ?? "";
const SEARCH_SITES = ["google", "youtube", "scholar", "wikipedia", "maps", "images", "news", "github", "stackoverflow", "amazon"];
/** Things new_document can create, each opened via its official ".new" shortcut or create URL. */
export const DOC_KINDS = ["doc", "sheet", "slides", "form", "drawing", "site", "keep", "event", "meeting", "word", "excel", "powerpoint", "notion", "figma", "figjam", "canva", "repo", "gist", "codepen", "replit"];
const DOC_GUIDE = "doc = Google Doc (essays, notes, 'Word doc'); sheet = Google Sheet (spreadsheet, 'Excel', budget, table); slides = Google Slides (PowerPoint, presentation, deck, pitch); form = Google Form (survey, quiz); drawing; site = Google Site; keep = Google Keep note; event = Google Calendar event; meeting = Google Meet call; word / excel / powerpoint = Microsoft 365 versions, only when the user says Microsoft, Office or 365; notion = Notion page; figma = Figma design; figjam = FigJam whiteboard; canva = Canva design; repo = GitHub repository; gist = GitHub gist; codepen = CodePen; replit = Replit project";
const SEARCH_ITEM = { type: "object", properties: { query: { type: "string" }, site: { type: "string", enum: SEARCH_SITES } }, required: ["query"] };

export const TOOLS: ToolDef[] = [
  { name: "get_current_tab", description: "Get the id, title and URL of the tab the user is looking at.", parameters: obj() },
  { name: "list_tabs", description: "List open tabs (id, title, host, active, audible, pinned, group). Optionally filter by text in the title or URL.", parameters: obj({ query: S("string", "Optional filter text") }) },
  { name: "read_page", description: "Read what a tab is about: title, URL, main heading, description, search query, video channel. Defaults to the current tab.", parameters: obj({ tabId: S("integer", "Tab id; omit for the current tab") }) },
  { name: "inspect_page", description: "See a web page like a user does: lists its links, buttons, inputs, search boxes, editors, dropdowns, tabs and menu items with refs (e.g. e12), plus headings and scroll position. Works on background tabs. Long pages: use query to filter by words, linkHost to keep links to one site, offset/nextOffset to page through, viewportOnly for just what's on screen. Refs stay valid while the element exists.", parameters: obj({ tabId: pageTab, query: S("string", "Optional words that must all appear in the element's name or link"), linkHost: S("string", "Optional: only links to this domain (and its subdomains)"), offset: S("integer", "Skip this many matching elements (use nextOffset from the last result)"), viewportOnly: S("boolean", "Only elements currently on screen") }) },
  { name: "click_control", description: "Click an element from inspect_page: follow a link, press a button, open a menu, tick a box, open a file or video. Reports where the tab ended up and any new tab it opened. double:true for things that open on double-click (e.g. Google Drive files). trusted:true sends a real mouse click if a normal click did nothing.", parameters: obj({ tabId: pageTab, ref: S("string", "Element ref from inspect_page, e.g. e12"), double: S("boolean", "Double-click"), trusted: S("boolean", "Use a real mouse click") }, ["ref"]) },
  { name: "type_text", description: "Type into a search box, input, text area or editor (ref from inspect_page). Without ref, types wherever the cursor is (e.g. the body of an open Google Doc). clear:true replaces what's there. submit:true presses Enter afterwards (searches, sends forms). Never for passwords or payment details.", parameters: obj({ tabId: pageTab, ref: S("string", "Field ref from inspect_page; omit to type at the cursor"), text: S("string", "Text to type; \\n for new lines"), clear: S("boolean", "Replace existing text"), submit: S("boolean", "Press Enter after typing") }, ["text"]) },
  { name: "press_key", description: "Press a key or shortcut in the page: Enter, Escape, Tab, ArrowDown, PageDown, Space, a letter (site shortcuts like YouTube's k to pause), or combos like Ctrl+A / Shift+Tab. ref focuses an element first.", parameters: obj({ tabId: pageTab, key: S("string", "Key or combo"), ref: S("string", "Optional element to focus first") }, ["key"]) },
  { name: "scroll_page", description: "Scroll a page (or its main inner pane in apps like Gmail, Drive or Docs) and return the words now on screen. Scrolling to the bottom of feeds and result lists (YouTube, Reddit, search results) loads more; inspect_page again afterwards to see the new items. ref: scroll that element into view, or scroll inside that pane.", parameters: obj({ tabId: pageTab, direction: S("string", "up or down", { enum: ["down", "up"] }), amount: S("number", "Screens to scroll, 0.25-10 (default 1)"), to: S("string", "Jump to the top or bottom", { enum: ["top", "bottom"] }), ref: S("string", "Optional element or pane ref") }) },
  { name: "get_page_text", description: "Read the actual words of a page (article, notes, doc, video description, search results) in chunks. find: jump to a phrase and get snippets around each match. viewportOnly: just what's on screen. Use nextOffset to keep reading.", parameters: obj({ tabId: pageTab, offset: S("integer", "Character offset (nextOffset from the last result)"), find: S("string", "Phrase to find and scroll to"), viewportOnly: S("boolean", "Only the text on screen") }) },
  { name: "select_option", description: "Choose an option in a dropdown (<select>) from inspect_page, by its visible text.", parameters: obj({ tabId: pageTab, ref: S("string", "Dropdown ref"), option: S("string", "Option text") }, ["ref", "option"]) },
  { name: "navigate_tab", description: "Go to a URL in an existing tab, or go back / forward / reload it.", parameters: obj({ tabId: pageTab, url: S("string", "https:// URL to open in this tab"), action: S("string", "Instead of url", { enum: ["back", "forward", "reload"] }) }) },
  { name: "take_screenshot", description: "See a tab as an image, exactly as it looks now (works on background tabs without switching to them). Use it when layout, images, video frames, charts, canvas apps or visual state matter, or when inspect_page and get_page_text don't explain what's on screen. The image arrives with your next turn. Use inspect_page to get refs before clicking.", parameters: obj({ tabId: pageTab }) },
  { name: "wait", description: "Wait for a slow page: a few seconds, or until some text appears.", parameters: obj({ tabId: pageTab, ms: S("integer", "Milliseconds, 200-10000"), text: S("string", "Wait until this text is on the page") }) },
  { name: "open_blank_tab", description: "Open a blank Chrome tab when the user requests a new tab without a destination.", parameters: obj({ background }) },
  { name: "get_focus_status", description: "Get the user's current Bodi focus session: task, status, minutes left, block and allow lists.", parameters: obj() },
  { name: "open_url", description: "Open a web page in a new tab.", parameters: obj({ url: S("string", "Full https:// URL"), background }, ["url"]) },
  { name: "research", description: "Look something up without showing the user a search page: runs a web search in a hidden tab and returns the results (title, url, snippet) for YOU to read. Use this first whenever the user wants you to find, recommend or pick resources, sites, papers or answers. Write focused queries yourself (exam/subject names, 'official', 'past papers pdf'), not the user's sentence. Return the best links, using open_workspace only when the user asks to open them.", parameters: obj({ query: S("string", "Focused search words you wrote") }, ["query"]) },
  { name: "preview_page", description: "Check a page before opening it for the user: loads it in a hidden tab and returns its title, description, text, links and how many PDF links it has, then closes it. Use it to confirm a result really has what the user wants (e.g. downloadable past papers, not a paywall or a forum).", parameters: obj({ url: S("string", "https:// URL from research results") }, ["url"]) },
  { name: "web_search", description: "Open a search results page in a new tab for the user to browse. Only when the user asks to see a search, or for YouTube/maps/shopping searches you will then work inside. To find and choose things yourself use research instead. Never use it to open an app or create something (use new_document, open_url or open_workspace).", parameters: obj({ query: S("string", "What to search for"), site: S("string", "Where to search", { enum: SEARCH_SITES }), background }, ["query"]) },
  { name: "new_document", description: `Create something new and open it in a new tab. Use this whenever the user wants to make, start or open a new file, deck, sheet, note, design, meeting or project. ${DOC_GUIDE}.`, parameters: obj({ kind: S("string", "What to create", { enum: DOC_KINDS }), background }, ["kind"]) },
  { name: "open_workspace", description: "Set up a work area in one go: opens relevant pages and searches in a named, coloured tab group. Include new documents only when the user explicitly requests them. Use only when the current request explicitly asks to open pages or searches.", parameters: obj({ title: S("string", "Group name, e.g. the task"), color: S("string", "Group colour", { enum: COLORS }), documents: S("array", "Explicitly requested files to create (new_document kinds)", { items: { type: "string", enum: DOC_KINDS }, maxItems: 3 }), urls: S("array", "https:// pages to open", { items: { type: "string" }, maxItems: 6 }), searches: S("array", "Searches to open as tabs", { items: SEARCH_ITEM, maxItems: 4 }), background }, ["title"]) },
  { name: "compose_email", description: "Open a new Gmail draft, pre-filled. The user reviews and presses Send themselves.", parameters: obj({ to: S("string", "Email address(es), comma separated"), subject: S("string", "Subject"), body: S("string", "Email text") }) },
  { name: "create_event", description: "Open a pre-filled Google Calendar event for the user to save. Times are the user's local time.", parameters: obj({ title: S("string", "Event title"), start: S("string", "Local start, YYYY-MM-DDTHH:MM (or YYYY-MM-DD for all day)"), end: S("string", "Local end, same format; default 1 hour after start"), details: S("string", "Description"), location: S("string", "Location") }, ["title"]) },
  { name: "focus_tab", description: "Switch to a tab and bring its window to the front.", parameters: obj({ tabId: S("integer", "Tab id") }, ["tabId"]) },
  { name: "group_tabs", description: "Put tabs into a named, coloured tab group.", parameters: obj({ tabIds, title: S("string", "Group name"), color: S("string", "Group colour", { enum: COLORS }) }, ["tabIds", "title"]) },
  { name: "ungroup_tabs", description: "Remove tabs from their groups.", parameters: obj({ tabIds }, ["tabIds"]) },
  { name: "pin_tabs", description: "Pin or unpin tabs.", parameters: obj({ tabIds, pinned: S("boolean", "true to pin, false to unpin") }, ["tabIds"]) },
  { name: "mute_tabs", description: "Mute or unmute tabs. Use all_audible to target every tab playing sound.", parameters: obj({ tabIds, all_audible: S("boolean", "Target every audible tab"), muted: S("boolean", "true to mute, false to unmute") }) },
  { name: "close_tabs", description: "Close tabs. The user is asked to confirm on their laptop first; closed tabs can be restored with Ctrl+Shift+T.", parameters: obj({ tabIds }, ["tabIds"]), confirm: true },
  { name: "reload_tab", description: "Reload a tab.", parameters: obj({ tabId: S("integer", "Tab id") }, ["tabId"]) },
  { name: "new_window", description: "Open a new browser window with up to 6 URLs, e.g. a clean workspace.", parameters: obj({ urls: S("array", "https:// URLs", { items: { type: "string" }, maxItems: 6 }) }, ["urls"]) },
  { name: "start_focus", description: "Start a Bodi focus timer for a task.", parameters: obj({ task: S("string", "What the user is working on"), duration: S("integer", "Minutes, 1-90") }, ["task", "duration"]) },
  { name: "start_break", description: "Give the user a break: pauses their focus block and Bodi Vision (so looking away or at the phone isn't flagged), then restarts focus and Vision automatically when the break ends. Use for 'give me a 5 minute break', 'pause', 'I need a breather'.", parameters: obj({ duration: S("integer", "Minutes, 1-30") }) },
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

const KIND_ALIASES: Record<string, string> = { document: "doc", docs: "doc", "google doc": "doc", spreadsheet: "sheet", sheets: "sheet", presentation: "slides", deck: "slides", slide: "slides", survey: "form", note: "keep", calendar: "event", meet: "meeting", ppt: "powerpoint", github: "repo" };
const docKind = (v: unknown): string | null => { const k = String(v ?? "").toLowerCase().trim(); return DOC_KINDS.includes(k) ? k : KIND_ALIASES[k] ?? null; };

const int = (v: unknown, lo: number, hi: number, name: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < lo || n > hi) throw `${name} must be an integer ${lo}-${hi}`;
  return n;
};
const ids = (v: unknown) => {
  if (!Array.isArray(v) || !v.length) throw "tabIds must be a non-empty list";
  return v.slice(0, 30).map((x) => int(x, 0, 2 ** 31, "tab id"));
};

/** Element refs from content/browser.js ("e12"); older extensions used 32 hex characters. */
const ref = (v: unknown) => {
  if (typeof v !== "string" || !/^(e\d{1,7}|[0-9a-f]{32})$/.test(v)) throw "ref must be an element ref from inspect_page, like e12";
  return v;
};
/** Optional tab id: omitted means the tab the user is looking at. */
const tab = (a: Record<string, unknown>) => (a.tabId === undefined || a.tabId === null ? {} : { tabId: int(a.tabId, 0, 2 ** 31, "tabId") });

/** Validate and normalise one tool call. Throws a string on failure. */
export function validateToolArgs(name: string, raw: unknown): Record<string, unknown> {
  if (!TOOL_NAMES.has(name)) throw `unknown tool ${name}`;
  const a = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  switch (name) {
    case "get_current_tab": case "get_focus_status": case "stop_focus": return {};
    case "list_tabs": return a.query ? { query: clean(a.query, 100) } : {};
    case "read_page": return a.tabId === undefined || a.tabId === null ? {} : { tabId: int(a.tabId, 0, 2 ** 31, "tabId") };
    case "inspect_page": {
      const query = clean(a.query, 120);
      const linkHost = cleanDomain(a.linkHost);
      if (a.linkHost && !linkHost) throw "linkHost must be a web domain";
      return { ...tab(a), ...(query && { query }), ...(linkHost && { linkHost }),
        ...(a.offset !== undefined && a.offset !== null && { offset: int(a.offset, 0, 5000, "offset") }), ...(a.viewportOnly === true && { viewportOnly: true }) };
    }
    case "click_control": return { ...tab(a), ref: ref(a.ref), ...(a.double === true && { double: true }), ...(a.trusted === true && { trusted: true }) };
    case "type_text": {
      if (typeof a.text !== "string" || !a.text.length) throw "text required";
      const text = a.text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").slice(0, 4000);
      return { ...tab(a), ...(a.ref !== undefined && a.ref !== null && a.ref !== "" && { ref: ref(a.ref) }), text, ...(a.clear === true && { clear: true }), ...(a.submit === true && { submit: true }) };
    }
    case "press_key": {
      const key = clean(a.key, 30);
      if (!/^((ctrl|control|shift|alt|option|meta|cmd|command)\+)*([\x21-\x7e]|enter|tab|escape|backspace|delete|arrowup|arrowdown|arrowleft|arrowright|pageup|pagedown|home|end|space|f5|f11)$/i.test(key)) throw "key must be a key name like Enter, Escape, ArrowDown, PageDown, Space, a single character or a combo like Ctrl+A";
      return { ...tab(a), key, ...(a.ref !== undefined && a.ref !== null && a.ref !== "" && { ref: ref(a.ref) }) };
    }
    case "scroll_page": {
      const out: Record<string, unknown> = { ...tab(a), direction: a.direction === "up" ? "up" : "down" };
      if (a.amount !== undefined && a.amount !== null) { const n = Number(a.amount); if (!Number.isFinite(n) || n < 0.25 || n > 10) throw "amount must be 0.25-10 screens"; out.amount = n; }
      if (a.to === "top" || a.to === "bottom") out.to = a.to;
      if (a.ref !== undefined && a.ref !== null && a.ref !== "") out.ref = ref(a.ref);
      return out;
    }
    case "get_page_text": {
      const find = clean(a.find, 120);
      return { ...tab(a), ...(a.offset !== undefined && a.offset !== null && { offset: int(a.offset, 0, 2_000_000, "offset") }), ...(find && { find }), ...(a.viewportOnly === true && { viewportOnly: true }) };
    }
    case "select_option": { const option = clean(a.option, 120); if (!option) throw "option required"; return { ...tab(a), ref: ref(a.ref), option }; }
    case "navigate_tab": {
      if (a.url !== undefined && a.url !== null && a.url !== "") { const url = safeUrl(a.url); if (!url) throw "url must be an http(s) web address"; return { ...tab(a), url }; }
      return { ...tab(a), action: a.action === "forward" || a.action === "reload" ? a.action : "back" };
    }
    case "take_screenshot": return tab(a);
    case "wait": {
      const text = clean(a.text, 120);
      return { ...tab(a), ms: int(a.ms ?? 1500, 200, 10_000, "ms"), ...(text && { text }) };
    }
    case "open_blank_tab": return { background: a.background === true };
    case "open_url": { const url = safeUrl(a.url); if (!url) throw "url must be an http(s) web address"; return { url, background: a.background === true }; }
    case "research": {
      const query = clean(searchWords(a), 200); if (!query) throw "query required";
      return { query };
    }
    case "preview_page": { const url = safeUrl(a.url); if (!url) throw "url must be an http(s) web address"; return { url }; }
    case "web_search": {
      const query = clean(searchWords(a), 300); if (!query) throw "query required";
      const site = SEARCH_SITES.includes(String(a.site)) ? String(a.site) : "google";
      return { query, site, ...(a.background === true && { background: true }) };
    }
    case "new_document": return { kind: docKind(a.kind) || "doc", ...(a.background === true && { background: true }) };
    case "open_workspace": {
      const title = clean(a.title, 40) || "Bodi";
      const documents = (Array.isArray(a.documents) ? a.documents : []).slice(0, 3).map(docKind).filter((k): k is string => !!k);
      const urls = (Array.isArray(a.urls) ? a.urls : []).slice(0, 6).map(safeUrl).filter((u): u is string => !!u);
      const searches = (Array.isArray(a.searches) ? a.searches : []).slice(0, 4).flatMap((x) => {
        const o = (x && typeof x === "object" ? x : { query: x }) as Record<string, unknown>;
        const query = clean(o.query, 200);
        return query ? [{ query, site: SEARCH_SITES.includes(String(o.site)) ? String(o.site) : "google" }] : [];
      });
      if (!documents.length && !urls.length && !searches.length) throw "give at least one document, url or search";
      return { title, color: COLORS.includes(String(a.color)) ? String(a.color) : "blue", documents, urls, searches, ...(a.background === true && { background: true }) };
    }
    case "compose_email": {
      const to = clean(a.to, 300).split(/[,;\s]+/).filter((e) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(e)).join(",");
      return { to, subject: clean(a.subject, 200), body: typeof a.body === "string" ? a.body.replace(/\u0000/g, "").slice(0, 2000) : "" };
    }
    case "create_event": {
      const title = clean(a.title, 150); if (!title) throw "title required";
      const out: Record<string, unknown> = { title, details: clean(a.details, 500), location: clean(a.location, 150) };
      const when = (v: unknown) => { const t = clean(v, 25); return /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(t) ? t.slice(0, 16) : null; };
      const start = when(a.start), end = when(a.end);
      if (a.start && !start) throw "start must be YYYY-MM-DDTHH:MM or YYYY-MM-DD";
      if (start) out.start = start;
      if (start && end && end.length === start.length && end > start) out.end = end;
      return out;
    }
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
    const id = typeof o.id === "string" && /^[\w.:-]{1,128}$/.test(o.id) ? o.id : `call_${i}`;
    const args = o.args && typeof o.args === "object" && !Array.isArray(o.args) ? (o.args as Record<string, unknown>) : {};
    return [{ id, name, args, result: o.result ?? null }];
  });
}

/** A screenshot the extension attached to this turn (base64 JPEG or PNG). */
export interface AgentImage { stepId: string; mime: "image/jpeg" | "image/png"; data: string; }
export const MAX_IMAGE_CHARS = 1_400_000; // about 1 MB of image; the extension sends 1280px JPEGs

/** Validate screenshots sent with a step. Only the newest one is used. */
export function parseImages(v: unknown, steps: AgentStep[]): AgentImage[] {
  if (!Array.isArray(v)) return [];
  const ids = new Set(steps.filter((s) => s.name === "take_screenshot").map((s) => s.id));
  const ok = v.flatMap((x) => {
    const o = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
    const mime = o.mime === "image/png" ? "image/png" : o.mime === "image/jpeg" ? "image/jpeg" : null;
    const data = typeof o.data === "string" && o.data.length <= MAX_IMAGE_CHARS && /^[A-Za-z0-9+/]+={0,2}$/.test(o.data) ? o.data : null;
    const stepId = typeof o.stepId === "string" && ids.has(o.stepId) ? o.stepId : null;
    return mime && data && stepId ? [{ stepId, mime, data } as AgentImage] : [];
  });
  return ok.slice(-1);
}

const BLIND_NOTE = "taken, but this model can't see images: use inspect_page or get_page_text to read the page";
/** For a model that reads text only: say so in every screenshot step instead of "attached". */
export function blindSteps(steps: AgentStep[]): AgentStep[] {
  return steps.map((s) => {
    const r = s.result as Record<string, unknown> | null;
    return s.name === "take_screenshot" && r && typeof r === "object" && "screenshot" in r ? { ...s, result: { ...r, screenshot: BLIND_NOTE } } : s;
  });
}
/** For a model that sees the image: only the step whose picture arrives this turn says "attached". */
export function seenSteps(steps: AgentStep[], images: AgentImage[]): AgentStep[] {
  const now = new Set(images.map((i) => i.stepId));
  return steps.map((s) => {
    const r = s.result as Record<string, unknown> | null;
    if (s.name !== "take_screenshot" || !r || typeof r !== "object" || !("screenshot" in r)) return s;
    return { ...s, result: { ...r, screenshot: now.has(s.id) ? "attached to this message as an image" : "shown in an earlier turn" } };
  });
}

/** Long browsing runs: keep recent results in full and older ones short so the prompt stays small. */
export const stepBudget = (index: number, count: number) => (index >= count - 3 ? 8000 : index >= count - 8 ? 1500 : 400);

export function resultText(r: unknown, max = 1500): string {
  let s: string;
  try { s = typeof r === "string" ? r : JSON.stringify(r ?? null); } catch { s = String(r); }
  return s.length > max ? s.slice(0, max) + "…" : s;
}

/** Look-ups and page navigation steps that don't belong in a recap of what was done. */
export const QUIET_TOOLS = /^(get_|list_|read_|inspect_|scroll_|take_screenshot$|wait$|research$|preview_page$)/;
/** Page interactions that can legitimately repeat with the same arguments (scrolling, Enter, back). */
export const REPEATABLE_TOOLS = /^(get_|list_|read_|inspect_|scroll_page|take_screenshot|press_key|click_control|type_text|navigate_tab|wait|select_option)/;

/** Plain-language recap of what was done, from the extension's per-step summaries. */
export function summarise(steps: AgentStep[]): string {
  const blocked = steps.filter((s) => s.name === "block_site" && (s.result as { ok?: boolean })?.ok !== false).map((s) => String(s.args.domain));
  const lines = steps.flatMap((s) => {
    if (s.name === "block_site" && blocked.length > 1 && (s.result as { ok?: boolean })?.ok !== false) return s === steps.find((x) => x.name === "block_site" && (x.result as { ok?: boolean })?.ok !== false) ? [`Blocked ${blocked.join(", ")} during focus.`] : [];
    const r = (s.result && typeof s.result === "object" ? s.result : {}) as { ok?: boolean; summary?: string; error?: string };
    if (QUIET_TOOLS.test(s.name)) return [];
    if (r.ok === false) return [`Couldn't ${s.name.replace(/_/g, " ")}: ${r.error || "failed"}.`];
    return r.summary ? [r.summary] : [];
  });
  return lines.length ? lines.join(" ").slice(0, 600) : "Nothing needed changing.";
}

// ---------------- rule-based agent (no model) ----------------
// Known apps and sites by the names people text. Values are where "open X" goes.
const SITES: Record<string, string> = {
  gmail: "https://mail.google.com", email: "https://mail.google.com", inbox: "https://mail.google.com", mail: "https://mail.google.com",
  "google calendar": "https://calendar.google.com", calendar: "https://calendar.google.com", "google drive": "https://drive.google.com", drive: "https://drive.google.com",
  "google docs": "https://docs.google.com/document", docs: "https://docs.google.com/document", "google sheets": "https://docs.google.com/spreadsheets", sheets: "https://docs.google.com/spreadsheets",
  "google slides": "https://docs.google.com/presentation", "google meet": "https://meet.google.com", meet: "https://meet.google.com", "google keep": "https://keep.google.com", keep: "https://keep.google.com",
  "google classroom": "https://classroom.google.com", classroom: "https://classroom.google.com", "google scholar": "https://scholar.google.com", scholar: "https://scholar.google.com",
  "google translate": "https://translate.google.com", translate: "https://translate.google.com", maps: "https://maps.google.com", "google maps": "https://maps.google.com",
  "google photos": "https://photos.google.com", photos: "https://photos.google.com", google: "https://www.google.com", "google forms": "https://docs.google.com/forms",
  youtube: "https://www.youtube.com", "youtube music": "https://music.youtube.com", notion: "https://www.notion.so", github: "https://github.com", gitlab: "https://gitlab.com",
  chatgpt: "https://chatgpt.com", claude: "https://claude.ai", gemini: "https://gemini.google.com", perplexity: "https://www.perplexity.ai",
  spotify: "https://open.spotify.com", "apple music": "https://music.apple.com", soundcloud: "https://soundcloud.com", wikipedia: "https://en.wikipedia.org",
  "khan academy": "https://www.khanacademy.org", quizlet: "https://quizlet.com", duolingo: "https://www.duolingo.com", coursera: "https://www.coursera.org",
  desmos: "https://www.desmos.com/calculator", wolfram: "https://www.wolframalpha.com", "wolfram alpha": "https://www.wolframalpha.com", overleaf: "https://www.overleaf.com",
  figma: "https://www.figma.com", canva: "https://www.canva.com", miro: "https://miro.com", trello: "https://trello.com", asana: "https://app.asana.com", linear: "https://linear.app", jira: "https://www.atlassian.com/software/jira",
  slack: "https://app.slack.com", discord: "https://discord.com/app", teams: "https://teams.microsoft.com", "microsoft teams": "https://teams.microsoft.com", zoom: "https://zoom.us",
  linkedin: "https://www.linkedin.com", whatsapp: "https://web.whatsapp.com", messenger: "https://www.messenger.com", outlook: "https://outlook.live.com",
  office: "https://www.office.com", "microsoft 365": "https://www.office.com", onedrive: "https://onedrive.live.com", dropbox: "https://www.dropbox.com",
  amazon: "https://www.amazon.com", netflix: "https://www.netflix.com", twitch: "https://www.twitch.tv", reddit: "https://www.reddit.com", x: "https://x.com", twitter: "https://x.com",
  instagram: "https://www.instagram.com", tiktok: "https://www.tiktok.com", facebook: "https://www.facebook.com", pinterest: "https://www.pinterest.com",
  "stack overflow": "https://stackoverflow.com", stackoverflow: "https://stackoverflow.com", vercel: "https://vercel.com", replit: "https://replit.com", codepen: "https://codepen.io",
  "hacker news": "https://news.ycombinator.com", bbc: "https://www.bbc.co.uk", "bbc news": "https://www.bbc.co.uk/news", weather: "https://www.google.com/search?q=weather",
};
const DISTRACTING = ["youtube.com", "tiktok.com", "instagram.com", "reddit.com", "x.com", "twitter.com", "facebook.com", "netflix.com", "twitch.tv", "primevideo.com", "disneyplus.com", "9gag.com", "snapchat.com", "pinterest.com"];
const FOCUS_BLOCKS = ["youtube.com", "tiktok.com", "instagram.com", "reddit.com", "x.com"];
const siteDomain = (w: string) => { const s = SITES[w.toLowerCase().trim()]; return s ? new URL(s).hostname.replace(/^www\./, "") : cleanDomain(/\./.test(w) ? w : `${w}.com`); };

/** Which new_document kind a phrase asks for, if any ("a powerpoint" → slides, "excel" → sheet …). */
export function createKind(t: string): string | null {
  const ms = /\b(microsoft|office|365|onedrive)\b/.test(t);
  if (/\b(power ?point|pptx?|slides?|slide ?deck|deck|presentation|pitch deck|keynote)\b/.test(t)) return ms || /\bpower ?point\b.*\b(microsoft|office)\b/.test(t) ? "powerpoint" : "slides";
  if (/\b(excel|spreadsheet|sheets?|xlsx|budget|table)\b/.test(t)) return ms ? "excel" : "sheet";
  if (/\b(word doc(ument)?|word file|ms word|microsoft word)\b/.test(t)) return ms ? "word" : "doc";
  if (/\b(google )?forms?\b|\bsurvey\b|\bquestionnaire\b/.test(t)) return "form";
  if (/\b(drawing|diagram)\b/.test(t)) return "drawing";
  if (/\b(whiteboard|figjam|brainstorm board)\b/.test(t)) return "figjam";
  if (/\bfigma\b/.test(t)) return "figma";
  if (/\bcanva\b|\bposter\b|\bflyer\b|\binstagram post\b/.test(t)) return "canva";
  if (/\bnotion\b/.test(t)) return "notion";
  if (/\b(repo|repository)\b/.test(t)) return "repo";
  if (/\bgist\b/.test(t)) return "gist";
  if (/\bcodepen\b|\bpen\b/.test(t)) return "codepen";
  if (/\breplit\b|\brepl\b/.test(t)) return "replit";
  if (/\b(google )?site\b|\bwebsite\b/.test(t) && /\b(new|create|make|build)\b/.test(t)) return "site";
  if (/\b(meet|meeting|video call|call link)\b/.test(t)) return "meeting";
  if (/\b(keep|sticky)\b|\bnote\b(?!s? (doc|document))/.test(t)) return "keep";
  if (/\b(doc|document|essay|report|letter|cv|resume|notes|paper|word)\b/.test(t)) return "doc";
  return null;
}

type PlannedAction = { name: string; args: Record<string, unknown> };
type Planned = PlannedAction & {
  needsTabs?: (tabs: TabInfo[], current: TabInfo | null) => PlannedAction[];
  /** Runs this action first, then plans the follow-up from its result. */
  then?: (result: unknown) => PlannedAction[];
  /** The final reply, from this action's result, once nothing is left to do. */
  answer?: (result: unknown) => string | null;
};
interface TabInfo { id: number; title?: string; host?: string; url?: string; audible?: boolean; active?: boolean; }

const VERBS = "open|search|look|google|close|mute|unmute|block|unblock|allow|start|stop|group|pin|remind|bookmark|make|create|new|set|give|take|find|email|schedule|add|play|write|draft|put";
function clauses(goal: string): string[] {
  return goal.split(new RegExp(`\\s*(?:,|;|\\band then\\b|\\bthen\\b|\\band also\\b|\\balso\\b|\\band\\b(?=\\s+(?:${VERBS})\\b)(?!\\s+open (?:them|it|those|these)\\b))\\s*`, "i")).map((c) => c.trim()).filter(Boolean);
}

const strip = (s: string) => s.replace(/^(?:please\s+|can you\s+|could you\s+|can u\s+|could u\s+|cn u\s+|pls\s+|bodi,?\s+|hey bodi,?\s+|i want to\s+|i need to\s+|i wanna\s+|help me\s+)+/i, "").trim();
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const pad = (n: number) => String(n).padStart(2, "0");

/** Best-effort local start time from "tomorrow at 3pm", "friday 10:30", "at 9". */
export function parseWhen(t: string, now = new Date()): string | null {
  const d = new Date(now);
  let dated = false;
  if (/\btomorrow\b/.test(t)) { d.setDate(d.getDate() + 1); dated = true; }
  else { const day = DAYS.findIndex((x) => new RegExp(`\\b${x}\\b`).test(t)); if (day >= 0) { d.setDate(d.getDate() + ((day - d.getDay() + 7) % 7 || 7)); dated = true; } }
  if (/\btoday\b|\btonight\b/.test(t)) dated = true;
  const m = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/.exec(t.replace(/\b\d{1,3}\s*(?:min|mins|minutes|hours?|hrs?)\b/g, ""));
  const hasTime = !!m && (!!m[3] || !!m[2] || /\bat\s+\d/.test(t));
  if (!dated && !hasTime) return null;
  if (!hasTime) return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  let h = +m![1]; const min = m![2] ? +m![2] : 0;
  if (m![3] === "pm" && h < 12) h += 12;
  if (m![3] === "am" && h === 12) h = 0;
  if (!m![3] && h < 8) h += 12; // "at 3" means the afternoon
  if (h > 23 || min > 59) return null;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(h)}:${pad(min)}`;
}

// ---------- finding things: look it up, then open the best results ----------
const FIND_VERB = /^(?:i\s+)?(?:find|fidn|fnd|get|show|give|send|link|recommend|suggest|look for|search for|need|want)\b/;
const FIND_WHAT = /\b(best|good|top|useful|decent|links?|resources?|sites?|websites?|past papers?|papers|notes|practice|revision|questions|courses?|tutorials?|guides?|materials?|places?)\b/;
/** The user wants tabs opened, not just links back. */
const WANTS_OPEN = /\b(open|pull (?:it |them |those )?up|launch|in (?:a )?(?:new )?tabs?)\b/;
const URL_IN_TEXT = /https?:\/\/\S+/;
const NOT_RESEARCH = /\b(videos?|youtube|shorts|songs?|music|playlists?|my (?:notes|docs?|files?|emails?|drive|documents?|tabs?))\b/;
const SEARCH_HOSTS = /(^|\.)(google|bing|duckduckgo|yahoo)\.|(^|\.)(youtube\.com|youtu\.be)$/;
const SOCIAL_HOSTS = /(^|\.)(reddit\.com|quora\.com|thestudentroom\.co\.uk|facebook\.com|tiktok\.com|instagram\.com|x\.com|twitter\.com|pinterest\.com)$/;
const OPENING_TOOLS = /^(open_url|open_workspace|new_window|click_control|navigate_tab|web_search|focus_tab)$/;
const MAX_PICKS = 3;

/** "find me the best past papers for X" and similar: the user wants sites chosen and opened, not a search page. */
export function isFindRequest(goal: string): boolean {
  const t = strip(goal.toLowerCase().replace(/[.!?]+$/, "").trim());
  return FIND_VERB.test(t) && FIND_WHAT.test(t) && !NOT_RESEARCH.test(t);
}

export const wantsOpen = (goal: string) => WANTS_OPEN.test(goal.toLowerCase());

/** The user's sentence without the asking: "can u find me the best past papers for X" → "best past papers X". */
export function researchQuery(clause: string): string {
  return strip(clause).replace(FIND_VERB, "").replace(/^\s*(?:me|us)\b/i, "")
    .replace(/\b(?:the|some|a few|any|please|pls|links?|(?:and )?open (?:them|it)|in (?:a )?(?:new )?tabs?)\b/gi, " ")
    .replace(/\b(?:do do|to (?:do|use|revise|practi[sc]e|study)|for(?: my| the| a)?)\b/gi, " ")
    .replace(/\s+/g, " ").trim().slice(0, 200);
}

type Found = { title: string; url: string };
const hostOfUrl = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };

/** The best few results from research steps: one per site, search engines skipped, forums last. */
export function bestResults(results: unknown[], max = MAX_PICKS): Found[] {
  const all = results.flatMap((r) => {
    const list = (r as { results?: unknown })?.results;
    return Array.isArray(list) ? list : [];
  }).flatMap((x) => {
    const o = (x ?? {}) as { title?: unknown; url?: unknown };
    const url = safeUrl(o.url);
    return url && !SEARCH_HOSTS.test(hostOfUrl(url)) ? [{ title: String(o.title ?? "").slice(0, 120), url }] : [];
  });
  const seen = new Set<string>();
  const unique = all.filter((x) => { const h = hostOfUrl(x.url); if (seen.has(h)) return false; seen.add(h); return true; });
  const social = (x: Found) => SOCIAL_HOSTS.test(hostOfUrl(x.url));
  return [...unique.filter((x) => !social(x)), ...unique.filter(social)].slice(0, max);
}

const groupTitle = (query: string) => (query.replace(/\b(best|good|top|useful|decent)\b/gi, "").replace(/\s+/g, " ").trim() || "Research").slice(0, 40);

function openPicks(query: string, picks: Found[]): PlannedAction {
  return { name: "open_workspace", args: { title: groupTitle(query), urls: picks.map((p) => p.url), color: "blue" } };
}

const shortTitle = (t: string) => (t.replace(/^PDF\s+/i, "").split(/\s+[|·–-]\s+/)[0].trim() || "Link").slice(0, 70);
/** One line per link, so texts and the chat show them cleanly. */
export function linkLines(picks: Found[]): string {
  return picks.map((p) => `• ${shortTitle(p.title)}: ${p.url}`).join("\n");
}
function linksReply(query: string, picks: Found[]): string {
  return `Here are good places for ${groupTitle(query)}:\n${linkLines(picks)}\nWant me to open them?`.slice(0, MAX_REPLY_CHARS);
}

const lookedUp = (steps: AgentStep[]) => steps.filter((s) => s.name === "research" && (s.result as { ok?: boolean } | null)?.ok !== false);

/**
 * Safety net for model turns on a find request that looked things up. If the user asked for tabs and
 * none were opened, open the best results. Otherwise make sure the reply actually carries links.
 */
export function finishFind(goal: string, steps: AgentStep[], reply: string): { action: PlannedAction } | { reply: string } | null {
  if (!isFindRequest(goal)) return null;
  const looked = lookedUp(steps);
  const picks = bestResults(looked.map((s) => s.result));
  if (!picks.length) return null;
  if (wantsOpen(goal)) {
    const opened = steps.some((s) => OPENING_TOOLS.test(s.name) && (s.result as { ok?: boolean } | null)?.ok !== false);
    return opened ? null : { action: openPicks(String(looked[0].args.query ?? goal), picks) };
  }
  if (URL_IN_TEXT.test(reply)) return null;
  const lead = reply.trim() || "Here are some good places to start:";
  return { reply: `${lead}\n${linkLines(picks)}`.slice(0, MAX_REPLY_CHARS) };
}

function planClause(raw: string, ctxTask?: string, now = new Date()): Planned[] {
  const c = strip(raw.replace(/[.!?]+$/, "").trim());
  const t = c.toLowerCase();
  let m: RegExpExecArray | null;
  const host = (tab: TabInfo) => (tab.host || "").toLowerCase();
  const matchHost = (d: string) => (tab: TabInfo) => host(tab) === d || host(tab).endsWith("." + d);

  if (/^(?:what|which|list|show)\b.*\btabs\b/.test(t)) return [{ name: "list_tabs", args: {} }];
  if (/^(?:what|which)\b.*\b(tab|page)\b/.test(t)) return [{ name: "get_current_tab", args: {} }];
  if (/^(?:open|create|make) (?:me )?(?:a )?new (?:blank )?tab(?: in the background)?$/.test(t)) {
    return [{ name: "open_blank_tab", args: { background: t.endsWith("in the background") } }];
  }
  // Start a work session with a timer and an outline.
  if ((m = /^(?:set (?:me )?up|get (?:me )?(?:ready|set up)|prep(?:are)?(?: me)?|workspace|lock (?:me )?in|let'?s (?:start|work on|do)|start (?:working on|writing|on)|time to (?:work on|study|do)|start my|begin my|open (?:up )?(?:a |my |the )?(?:(?:study|focus) )?(?:session|lock[ -]?in))\b\s*(?:a |my |the )?(?:workspace |session |everything )?(?:for |to |on )?(?:my |the |a )?(.*)$/.exec(t))) {
    const p = rulePlan(`start ${m[1]}`, ctxTask);
    const dm = /(\d{1,3})\s*(min|mins|minutes|m|h|hr|hrs|hours?)\b/.exec(t);
    const duration = dm ? Math.min(90, Math.max(1, +dm[1] * (/^h/.test(dm[2]) ? 60 : 1))) : 25;
    const task = (m[1].replace(/\b(for )?\d{1,3}\s*(min|mins|minutes|m|h|hr|hrs|hours?)\b/g, "").replace(/\s+/g, " ").trim() || ctxTask || "Focus session").replace(/\b\w/g, (x) => x.toUpperCase()).slice(0, 80);
    const out: Planned[] = [{ name: "start_focus", args: { task, duration } }];
    if (p.ok && Array.isArray(p.command.payload.outline)) out.push({ name: "set_outline", args: { items: p.command.payload.outline } });
    return out;
  }
  // Find and choose things: look them up, then open the best few (a plain search if nothing came back).
  // Links back by default; tabs only when the user asks for them.
  if (isFindRequest(c)) {
    const query = researchQuery(c);
    const open = wantsOpen(c);
    if (query) return [{
      name: "research", args: { query },
      then: (result) => {
        const picks = bestResults([result]);
        if (!picks.length) return [{ name: "web_search", args: { query, site: "google" } }];
        return open ? [openPicks(query, picks)] : [];
      },
      answer: (result) => {
        const picks = bestResults([result]);
        return picks.length && !open ? linksReply(query, picks) : null;
      },
    }];
  }
  // Email
  if ((m = /^(?:write|draft|send|compose|start|new)?\s*(?:an?\s+)?(?:e-?mail|mail)\b\s*(?:to\s+)?([^\s]+@[^\s]+)?\s*(?:about|re|regarding|saying|that)?\s*(.*)$/.exec(t)) || (m = /^email\s+([^\s]+@[^\s]+|\w+)\s*(?:about|re|regarding|saying|that)?\s*(.*)$/.exec(t))) {
    const to = m[1] && m[1].includes("@") ? m[1] : "";
    const rest = (m[1] && !to ? "" : "") + (m[2] || "");
    return [{ name: "compose_email", args: { to, subject: rest ? rest.charAt(0).toUpperCase() + rest.slice(1, 120) : "" } }];
  }
  // Calendar
  if (/\b(schedule|calendar|add (?:an? )?event|book (?:a |an )?(?:slot|time|meeting)|put .* on my calendar|meeting with|event for)\b/.test(t) && !/^open\b/.test(t)) {
    const title = c.replace(/\b(schedule|add|an?|event|to|on|in|my|calendar|put|book|slot|time|for|tomorrow|today|tonight|at\s+\d{1,2}(:\d{2})?\s*(am|pm)?|\d{1,2}(:\d{2})?\s*(am|pm)|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi, " ").replace(/\s+/g, " ").trim();
    const start = parseWhen(t, now);
    return [{ name: "create_event", args: { title: title || "Focus time", ...(start ? { start } : {}) } }];
  }
  // "open notion" opens the app; "open a notion page" / "new notion page" creates one.
  if ((m = /^(?:open|go to|launch|pull up)\s+(?:my\s+)?([a-z0-9 .]+?)$/.exec(t)) && SITES[m[1]]) return [{ name: "open_url", args: { url: SITES[m[1]] } }];
  // Create something new (also "open a powerpoint", "I need a spreadsheet").
  const timerRequest = /^start (?:a |my |the )?(?:\d+[ -]*(?:min(?:ute)?s?|m)[ -]+)?(?:focus\b|timer\b)/.test(t);
  const kind = timerRequest ? null : createKind(t);
  if (kind && /\b(new|create|make|start|open|need|want|blank|fresh|give me|build|draft)\b/.test(t) && !/\b(search|look up|find)\b/.test(t)) {
    return [{ name: "new_document", args: { kind } }];
  }
  // Play music / video
  if ((m = /^play\s+(.+?)(?:\s+on\s+(spotify|youtube))?$/.exec(t))) {
    const q = m[1];
    return m[2] === "spotify" ? [{ name: "open_url", args: { url: `https://open.spotify.com/search/${encodeURIComponent(q)}` } }] : [{ name: "web_search", args: { query: q, site: "youtube" } }];
  }
  if ((m = /^(?:directions|navigate|route)\s+(?:to\s+)?(.+)$/.exec(t))) return [{ name: "open_url", args: { url: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(m[1])}` } }];
  if ((m = /^translate\s+(.+?)(?:\s+(?:in)?to\s+(\w+))?$/.exec(t))) return [{ name: "open_url", args: { url: `https://translate.google.com/?sl=auto&text=${encodeURIComponent(m[1])}&op=translate` } }];
  if ((m = /^(?:search(?: for)?|look up|google|find|what is|what's|who is|how to|how do i)\s+(.+?)(?:\s+on\s+(youtube|google scholar|scholar|wikipedia|maps|google maps|github|amazon|stack ?overflow|images|news))?$/.exec(t))) {
    const where = (m[2] || "google").replace("google ", "").replace(/\s/g, "");
    const q = /^(what|who|how)/.test(t) ? c : m[1];
    return [{ name: "web_search", args: { query: q, site: SEARCH_SITES.includes(where) ? where : "google" } }];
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
  if (/\b(unmute|mute|silence|quiet)\b/.test(t)) return [{ name: "mute_tabs", args: { all_audible: true, muted: !/\bunmute\b/.test(t) } }];
  if ((m = /\b(?:group|organi[sz]e|tidy|sort)\b\s+(?:all\s+)?(?:my\s+|the\s+)?(.*?)\s*tabs?(?:\s+(?:as|into|called|named)\s+(.+))?$/.exec(t))) {
    const what = m[1].trim(), title = (m[2] || what || ctxTask || "Focus").slice(0, 40);
    return [{ name: "list_tabs", args: {}, needsTabs: (tabs) => {
      const d = what && !/^(all|open|these|my)$/.test(what) ? siteDomain(what.split(/\s+/)[0]) : null;
      const pick = d ? tabs.filter(matchHost(d)) : tabs.filter((x) => !DISTRACTING.some((dd) => matchHost(dd)(x)));
      return pick.length ? [{ name: "group_tabs", args: { tabIds: pick.map((x) => x.id), title, color: "blue" } }] : [];
    } }];
  }
  if ((m = /^(unblock|allow|whitelist|block)\s+(?:me from\s+)?(.+?)(?:\s+for\s+\d.*)?$/.exec(t))) {
    const words = m[2].replace(/\bsocial media\b/g, "social").split(/\s*(?:,|and|&)\s*|\s+/).filter((w) => w && !/^(sites?|websites?|apps?|the|my)$/.test(w));
    const ds = words.map((w) => (/^(social|social media|distractions?|distracting)$/.test(w) ? FOCUS_BLOCKS : [siteDomain(w)])).flat().filter((d): d is string => !!d);
    if (ds.length) return [...new Set(ds)].map((d) => ({ name: m![1] === "block" ? "block_site" : m![1] === "unblock" ? "unblock_site" : "allow_site", args: { domain: d } }));
  }
  if ((m = /\b(?:remind me|reminder)\s+(?:in\s+)?(\d{1,3})\s*(min|mins|minutes|m|h|hr|hrs|hours?)\b\s*(?:to\s+)?(.*)$/.exec(t)) || (m = /\b(?:remind me|reminder)\s+(?:to\s+)?(.+?)\s+in\s+(\d{1,3})\s*(min|mins|minutes|m|h|hr|hrs|hours?)\b/.exec(t))) {
    const [n, unit, msg] = /^\d/.test(m[1]) ? [m[1], m[2], m[3]] : [m[2], m[3], m[1]];
    return [{ name: "set_reminder", args: { minutes: Math.min(720, Math.max(1, +n * (/^h/.test(unit) ? 60 : 1))), message: msg || "Time to check in." } }];
  }
  if ((m = /\b(?:set )?(?:a )?timer (?:for )?(\d{1,3})\s*(min|mins|minutes|m|h|hr|hrs|hours?)\b/.exec(t))) {
    return [{ name: "set_reminder", args: { minutes: Math.min(720, +m[1] * (/^h/.test(m[2]) ? 60 : 1)), message: "Timer's up." } }];
  }
  if (/\bbookmark\b/.test(t)) return [{ name: "add_bookmark", args: {} }];
  if (/\bpin\b/.test(t)) return [{ name: "get_current_tab", args: {}, needsTabs: (_tabs, cur) => (cur ? [{ name: "pin_tabs", args: { tabIds: [cur.id], pinned: true } }] : []) }];
  if (/\b(what|which)\b.*\b(tab|page|on)\b|\bstatus\b|\bhow long\b|\btime left\b/.test(t)) return [{ name: "get_focus_status", args: {} }];
  // Open an app or site by name ("open notion", "go to bbc news", "open canva.com").
  if ((m = /^(?:open|go to|launch|pull up|take me to|show me|visit|load)\s+(?:up\s+)?(?:my\s+|the\s+)?(.+?)$/.exec(t))) {
    const what = m[1].replace(/\s+(?:tab|site|website|page|app)$/, "").trim();
    const url = SITES[what] || (/\.[a-z]{2,}(\/|$)/.test(what) ? safeUrl(what) : /^[a-z0-9-]{2,30}$/.test(what) ? `https://www.${what}.com` : null);
    if (url) return [{ name: "open_url", args: { url } }];
    return [{ name: "web_search", args: { query: what, site: "google" } }];
  }
  const p = rulePlan(c, ctxTask);
  if (p.ok) {
    const { type, payload } = p.command;
    if (type === "stop_focus") return [{ name: "stop_focus", args: {} }];
    if (type === "start_break") return [{ name: "start_break", args: { duration: payload.duration } }];
    const task = String(payload.task);
    const out: Planned[] = [{ name: "start_focus", args: { task, duration: payload.duration } }];
    if (type === "setup_workspace" && Array.isArray(payload.outline)) out.push({ name: "set_outline", args: { items: payload.outline } });
    return out;
  }
  if (SITES[t]) return [{ name: "open_url", args: { url: SITES[t] } }];
  return [];
}

// A model can propose browser work before or after starting the timer. Starting a block
// alone never authorizes those side effects, including in a previously queued first turn.
const NAVIGATION_TOOLS = new Set([
  "open_url", "open_workspace", "open_blank_tab", "new_window", "new_document", "web_search",
  "navigate_tab", "click_control", "focus_tab", "compose_email", "create_event",
]);
const OPEN_REQUEST = /^(?:(?:please|also) )?(?:open(?: up)?|pull up|bring up|launch|visit|load|go to|take me to|show me)\s+(?!(?:(?:up|a|an|the|my|new)\s+)*(?:(?:study|focus)\s+)?(?:session|lock[ -]?in|timer)\b)\S/i;

export function lockInActions(goal: string, steps: AgentStep[], actions: AgentAction[], task?: string): AgentTurn {
  // The shipped Mac app wraps its newest user message with local timer and chat context.
  const marker = "Latest user message: ";
  const request = goal.startsWith("Bodi desktop.") && goal.includes(marker) ? goal.slice(goal.lastIndexOf(marker) + marker.length) : goal;
  const parts = clauses(request);
  const requestedStart = parts.some(part => planClause(part, task).some(action => action.name === "start_focus"));
  if (!requestedStart && ![...steps, ...actions].some(action => action.name === "start_focus")) {
    return { done: false, actions };
  }
  const opensTabs = parts.some(part => OPEN_REQUEST.test(strip(part)))
    || /\b(?:and|then)\s+open (?:them|it|those|these)\b/i.test(request);
  const asksForResearch = parts.some(isFindRequest);
  const asksToBlock = parts.some(part => /^block\b/i.test(strip(part)));
  const allowed = actions.filter(({ name }) => {
    if (NAVIGATION_TOOLS.has(name)) return opensTabs;
    if (name === "research" || name === "preview_page") return opensTabs || asksForResearch;
    if (name === "block_site") return asksToBlock;
    return true;
  });
  return allowed.length ? { done: false, actions: allowed } : ruleAgentTurn(request, steps, task);
}

const key = (name: string, args: Record<string, unknown>) => {
  let norm: unknown = args;
  try { norm = validateToolArgs(name, args); } catch { /* compare raw */ }
  return `${name}:${JSON.stringify(norm)}`;
};

/** Deterministic agent: plans every clause, runs tab look-ups first, then the actions that depend on them. */
export function ruleAgentTurn(goal: string, steps: AgentStep[], ctxTask?: string, now = new Date()): AgentTurn {
  const planned = clauses(goal).flatMap((c) => planClause(c, ctxTask, now));
  if (!planned.length) {
    return { done: true, reply: "I can open apps and sites, make new Docs, Slides, Sheets, Notion pages or Figma files, draft emails, add calendar events, set up a study workspace, group, mute or close tabs, block sites and run timers. Try: set me up for my history essay." };
  }
  const done = new Set(steps.map((s) => key(s.name, s.args)));
  const tabsStep = [...steps].reverse().find((s) => s.name === "list_tabs");
  const curStep = [...steps].reverse().find((s) => s.name === "get_current_tab");
  const tabs = ((tabsStep?.result as { tabs?: TabInfo[] })?.tabs) || [];
  const cur = ((curStep?.result as { tab?: TabInfo })?.tab) || null;
  const next: PlannedAction[] = [];
  for (const p of planned) {
    if (p.then) {
      const ran = [...steps].reverse().find((s) => key(s.name, s.args) === key(p.name, p.args));
      next.push(...(ran ? p.then(ran.result) : [{ name: p.name, args: p.args }]));
      continue;
    }
    if (p.needsTabs) {
      const lookupDone = p.name === "list_tabs" ? !!tabsStep : !!curStep;
      if (!lookupDone) { next.push({ name: p.name, args: p.args }); continue; }
      next.push(...p.needsTabs(tabs, cur));
    } else next.push(p);
  }
  const todo = next.filter((a, i) => !done.has(key(a.name, a.args)) && next.findIndex((b) => key(b.name, b.args) === key(a.name, a.args)) === i);
  if (!todo.length && planned.length === 1 && !planned[0].needsTabs) {
    const label = (tab: TabInfo) => tab.title || tab.host || "Untitled";
    if (planned[0].name === "list_tabs" && tabsStep) {
      const names = tabs.slice(0, 8).map(label);
      return { done: true, reply: names.length ? `Open tabs include ${names.join(", ")}.`.slice(0, 600) : "I couldn’t find any open tabs." };
    }
    if (planned[0].name === "get_current_tab" && cur) return { done: true, reply: `You’re on ${label(cur)}.` };
  }
  const answers = planned.flatMap((p) => {
    const ran = p.answer && [...steps].reverse().find((s) => key(s.name, s.args) === key(p.name, p.args));
    const text = ran ? p.answer!(ran.result) : null;
    return text ? [text] : [];
  });
  if (!todo.length && answers.length) return { done: true, reply: [summarise(steps), ...answers].filter((x) => x !== "Nothing needed changing.").join("\n").slice(0, MAX_REPLY_CHARS) };
  if (!todo.length || steps.length >= MAX_AGENT_STEPS) return { done: true, reply: summarise(steps) };
  const lookups = todo.filter((a) => a.name === "list_tabs" || a.name === "get_current_tab");
  const batch = (lookups.length ? lookups : todo).slice(0, MAX_ACTIONS_PER_TURN);
  return { done: false, actions: batch.map((a, i) => toAction(`rule_${steps.length + i}`, a.name, a.args)) };
}
