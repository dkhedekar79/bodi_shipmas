// Looking things up for the agent without handing the user a search page. research() runs a web
// search in a background tab Bodi opens itself, reads the results list and closes the tab again;
// preview_page() does the same for one page so the agent can check a site before opening it for real.
// The readers below run inside the page (chrome.scripting), so each must be self-contained.

// DuckDuckGo's plain HTML results give real links and never show a consent wall. Bing is the
// fallback; its links decode to the real address. (Google now hides result links behind opaque
// /goto tokens, so its results page can't tell Bodi where a result actually goes.)
const ENGINES = [
  { name: "duckduckgo", url: (q) => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, read: () => readDuckDuckGoResults },
  { name: "bing", url: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=en`, read: () => readBingResults },
];
const LOAD_MS = 12_000;
const RETRY_MS = 900;
const MAX_RESULTS = 8;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function settled(tabId, ms = LOAD_MS) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t) return null;
    if (t.status === "complete" && !t.pendingUrl) return t;
    await sleep(200);
  }
  return chrome.tabs.get(tabId).catch(() => null);
}

async function inTab(tabId, func, args = []) {
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, func, args });
    return r?.result ?? null;
  } catch {
    return null;
  }
}

/** A background tab that is always closed again, whatever happens inside `use`. */
async function withScratchTab(url, use) {
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    return await use(tab.id);
  } finally {
    await chrome.tabs.remove(tab.id).catch(() => {});
  }
}

// ---------- page readers (run in the page) ----------

export function readBingResults(max) {
  const real = (href) => {
    try {
      const u = new URL(href, location.href);
      if (!/(^|\.)bing\.com$/.test(u.hostname)) return u.href;
      const enc = u.pathname === "/ck/a" && u.searchParams.get("u");
      if (!enc || !enc.startsWith("a1")) return null;
      const b64 = enc.slice(2).replace(/-/g, "+").replace(/_/g, "/");
      return atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    } catch { return null; }
  };
  const out = [], seen = new Set();
  for (const a of document.querySelectorAll("li.b_algo h2 a")) {
    const url = real(a.getAttribute("href") || "");
    if (!url || !/^https?:/.test(url) || seen.has(url)) continue;
    seen.add(url);
    const box = a.closest("li.b_algo");
    const snippet = (box?.querySelector(".b_caption p, .b_lineclamp2, .b_lineclamp3, .b_lineclamp4")?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 260);
    out.push({ title: a.innerText.trim().slice(0, 160), url: url.slice(0, 400), snippet });
    if (out.length >= max) break;
  }
  return { results: out };
}

export function readDuckDuckGoResults(max) {
  const out = [], seen = new Set();
  for (const a of document.querySelectorAll("a.result__a")) {
    let url = a.href;
    try {
      const u = new URL(url, location.href);
      if (u.hostname.endsWith("duckduckgo.com") && u.searchParams.get("uddg")) url = u.searchParams.get("uddg");
      if (new URL(url).hostname.endsWith("duckduckgo.com")) continue;
    } catch { continue; }
    if (!/^https?:/.test(url) || seen.has(url)) continue;
    seen.add(url);
    const snippet = (a.closest(".result")?.querySelector(".result__snippet")?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 260);
    out.push({ title: a.innerText.trim().slice(0, 160), url: url.slice(0, 400), snippet });
    if (out.length >= max) break;
  }
  return { results: out };
}

export function readPreview(maxText) {
  const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const root = document.querySelector("main, article, [role=main]") || document.body;
  const text = clean(root?.innerText).slice(0, maxText);
  const links = [], seen = new Set();
  let pdfs = 0;
  for (const a of document.querySelectorAll("a[href]")) {
    const href = a.href;
    if (!/^https?:/.test(href)) continue;
    if (/\.pdf(\?|#|$)/i.test(href)) pdfs++;
    const label = clean(a.innerText || a.getAttribute("aria-label") || a.title).slice(0, 90);
    if (label.length < 3 || seen.has(href) || links.length >= 25) continue;
    seen.add(href);
    links.push({ text: label, url: href.slice(0, 300) });
  }
  return {
    pdf: document.contentType === "application/pdf",
    title: clean(document.title).slice(0, 160),
    description: clean(document.querySelector("meta[name=description], meta[property='og:description']")?.content).slice(0, 300),
    text, links, pdfLinks: pdfs,
    signIn: !!document.querySelector("input[type=password]"),
  };
}

// ---------- tools ----------

async function searchWith(engine, query) {
  return withScratchTab(engine.url(query), async (tabId) => {
    await settled(tabId);
    const read = engine.read();
    let r = await inTab(tabId, read, [MAX_RESULTS]);
    if (r && !r.results?.length) { await sleep(RETRY_MS); r = await inTab(tabId, read, [MAX_RESULTS]); }
    return r?.results || [];
  });
}

/** Search the web in the background and return the results list (titles, links, snippets). */
export async function research(query) {
  const q = String(query || "").trim().slice(0, 200);
  if (!q) return { ok: false, error: "query required" };
  for (const engine of ENGINES) {
    const results = await searchWith(engine, q);
    if (!results.length) continue;
    return {
      ok: true, query: q, engine: engine.name, results,
      summary: `Looked up “${q}” (${results.length} results, nothing opened yet).`,
      next: "Pick the most useful results (official sources first), check promising ones with preview_page if unsure, then open the best 2-4 with open_workspace.",
    };
  }
  return { ok: false, error: "The search came back empty or was blocked. Try other words, or use web_search to show the user the results page." };
}

const PREVIEW_TEXT = 2500;
const PDF_NOTE = "This link is a PDF document (Chrome shows it in its viewer, so Bodi can't read inside it). Its title and the search snippet are what you know about it; it is usually the paper itself.";
const isPdfUrl = (u) => { try { return /\.pdf$/i.test(new URL(u).pathname); } catch { return false; } };

/** Open one page in the background, read it, and close it again. PDFs are reported, not read. */
export async function previewPage(url) {
  if (isPdfUrl(url)) return { ok: true, url, pdf: true, note: PDF_NOTE, summary: "Checked a PDF link." };
  return withScratchTab(url, async (tabId) => {
    const t = await settled(tabId);
    const r = await inTab(tabId, readPreview, [PREVIEW_TEXT]);
    if (!r) return { ok: false, url, error: "Couldn't read that page (it may block extensions or never finished loading)." };
    const where = (t?.url || url).slice(0, 400);
    if (r.pdf) return { ok: true, url: where, pdf: true, title: (t?.title || "").slice(0, 160), note: PDF_NOTE, summary: "Checked a PDF link." };
    return { ok: true, url: where, ...r, summary: `Checked ${r.title || url}.` };
  });
}
