// Bodi context reader. Runs on web pages but stays idle unless a focus session is active.
// Reads what the page is about (title, search query, video channel, first heading) and how it's
// being used (scroll speed, number of clicks and key presses, time on page). Never reads what you
// type, form fields, cookies or page content beyond those few fields. Reports go only to the Bodi
// service worker in this browser, which decides whether the page fits your current task.
(() => {
  if (window.top !== window || window.__bodiContext) return;
  window.__bodiContext = true;

  // Bodi website bridge: on Bodi's own site (and local dev), mark that the extension is installed
  // and let the site open Bodi Vision or the Focus Studio. Pairing is checked again in the service
  // worker, which accepts it only from the production Bodi origin.
  const BODI_SITE = /^(bodi-shipmas\.vercel\.app|usebodi\.vercel\.app|[a-z0-9-]*bodi[a-z0-9-]*\.netlify\.app|localhost|127\.0\.0\.1)$/;
  if (BODI_SITE.test(location.hostname) && (location.protocol === "https:" || /^(localhost|127\.0\.0\.1)$/.test(location.hostname))) {
    const root = document.documentElement;
    root.dataset.bodiExtension = chrome.runtime.getManifest().version;
    const markPaired = async () => { try { root.dataset.bodiPaired = (await chrome.storage.local.get("pairing")).pairing ? "1" : "0"; } catch {} };
    markPaired();
    chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c.pairing) markPaired(); });
    // The signed-in site can pair this browser in one click (with a single-use code it just made
    // for the user's own account) and open Bodi Vision for calibration. Replies go back by postMessage.
    window.addEventListener("message", async (e) => {
      if (e.source !== window || e.origin !== location.origin) return;
      const d = e.data;
      if (!d || d.source !== "bodi-site") return;
      const answer = (result) => window.postMessage({ source: "bodi-extension", id: d.id, ...result }, location.origin);
      try {
        if (d.type === "open_studio") { await chrome.runtime.sendMessage({ type: "open-studio" }); answer({ ok: true }); }
        else if (d.type === "open_vision") { await chrome.runtime.sendMessage({ type: "open-vision" }); answer({ ok: true }); }
        // The site just queued a request (lock-in chat): pick it up now instead of on the 30 s alarm.
        else if (d.type === "poll") { const r = await chrome.runtime.sendMessage({ type: "poll-now" }); answer({ ok: !!r?.ok }); }
        else if (d.type === "pair" && typeof d.code === "string" && d.code.length <= 64) {
          const r = await chrome.runtime.sendMessage({ type: "pair", code: d.code });
          answer({ ok: !!r?.ok, error: r?.ok ? undefined : r?.message || r?.error || "pairing failed" });
        }
      } catch (err) { answer({ ok: false, error: String(err?.message || err) }); }
    });
  }

  let active = false, url = location.href, since = Date.now(), lastAsked = "";
  let scrollPx = 0, lastY = window.scrollY, clicks = 0, keys = 0, windowStart = Date.now();

  const host = () => location.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
  const text = (sel) => (document.querySelector(sel)?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 200);
  const param = (...names) => { const u = new URL(location.href); for (const n of names) { const v = u.searchParams.get(n); if (v) return v.slice(0, 200); } return ""; };

  function kind() {
    const h = host(), p = location.pathname;
    if (h.endsWith("youtube.com")) return p.startsWith("/shorts") ? "shorts" : p.startsWith("/watch") ? "video" : p.startsWith("/results") ? "search" : (p === "/" || p.startsWith("/feed")) ? "feed" : "other";
    if (h.endsWith("tiktok.com")) return p.includes("/search") ? "search" : "shorts";
    if (h.endsWith("instagram.com")) return p.startsWith("/reel") ? "shorts" : p === "/" || p.startsWith("/explore") ? "feed" : "other";
    if (h.endsWith("reddit.com")) return p.includes("/comments/") ? "article" : p.startsWith("/search") ? "search" : "feed";
    if (h === "x.com" || h.endsWith("twitter.com")) return p.includes("/status/") ? "article" : p.startsWith("/search") ? "search" : "feed";
    if (h.endsWith("facebook.com")) return p.startsWith("/reel") ? "shorts" : p.startsWith("/watch") ? "video" : "feed";
    if (h.endsWith("netflix.com") || h.endsWith("twitch.tv") || h.endsWith("primevideo.com") || h.endsWith("disneyplus.com")) return p.length > 1 ? "video" : "feed";
    return document.querySelector("article") ? "article" : "other";
  }

  function page() {
    const h = host();
    let title = document.title.replace(/\s*[-|–]\s*(YouTube|TikTok|Instagram|Reddit|X|Twitch|Netflix|Facebook)\s*$/i, "").replace(/^\(\d+\)\s*/, "");
    const channel = h.endsWith("youtube.com") ? text("ytd-watch-metadata ytd-channel-name a, #owner #channel-name a, ytd-video-owner-renderer ytd-channel-name a") : h.endsWith("twitch.tv") ? text("h1") : "";
    return {
      host: h, kind: kind(), title: title.slice(0, 200), query: param("search_query", "q", "query", "keyword"), channel,
      headings: h.endsWith("youtube.com") ? "" : text("h1"),
      description: (document.querySelector('meta[name="description"]')?.content || "").slice(0, 300),
      path: location.pathname.slice(0, 120) + (param("v") ? `?v=${param("v")}` : ""),
    };
  }

  function behaviour() {
    const mins = Math.max(0.25, (Date.now() - windowStart) / 60000);
    return { dwellSec: Math.round((Date.now() - since) / 1000), scrollScreensPerMin: Math.round((scrollPx / Math.max(1, innerHeight)) / mins * 10) / 10, clicks, keys };
  }

  addEventListener("scroll", () => { scrollPx += Math.abs(window.scrollY - lastY); lastY = window.scrollY; }, { passive: true });
  addEventListener("wheel", (e) => { if (window.scrollY === lastY) scrollPx += Math.abs(e.deltaY); }, { passive: true }); // feeds that scroll inner panes
  addEventListener("click", () => { clicks++; }, true);
  addEventListener("keydown", () => { keys++; }, true); // counts only; never which key

  async function report(reason) {
    let r;
    try { r = await chrome.runtime.sendMessage({ type: "context:page", reason, page: page(), behaviour: behaviour() }); } catch { return; }
    const d = r?.data;
    active = !!d?.active;
    if (!active || !d.show) return;
    if (d.show === "ask" && lastAsked === location.href) return;
    lastAsked = location.href;
    banner(d);
  }

  // ---------- in-page question / nudge (shadow DOM so the site can't style or read it) ----------
  let host$ = null;
  function banner(d) {
    host$?.remove();
    host$ = document.createElement("div");
    host$.style.cssText = "position:fixed;z-index:2147483647;right:20px;bottom:20px;";
    const root = host$.attachShadow({ mode: "closed" });
    const off = d.show === "nudge";
    root.innerHTML = `<style>
      .b{font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#201c2c;background:#fff;border-radius:16px;padding:16px 18px;width:340px;box-shadow:0 0 0 1px #e3dcec,0 18px 42px -12px #3d2a7a44}
      .t{font-weight:600;margin-bottom:4px} .w{color:#50485f;font-size:12.5px;margin:6px 0 12px} .w li{margin-left:16px}
      .r{display:flex;gap:8px;flex-wrap:wrap} button{font:600 13px system-ui;border:0;border-radius:10px;height:34px;padding:0 12px;cursor:pointer}
      .p{background:#4a3cc0;color:#fff} .s{background:#f0ecfa;color:#201c2c} .x{position:absolute;top:8px;right:10px;background:none;color:#665f76;height:auto;padding:4px}
      .e{font:500 10.5px ui-monospace,monospace;letter-spacing:.08em;text-transform:uppercase;color:#4a3cc0}
    </style>
    <div class="b" role="dialog" aria-label="Bodi">
      <button class="x" data-a="close" aria-label="Dismiss">✕</button>
      <div class="e">Bodi · ${off ? "looks off task" : "quick check"}</div>
      <div class="t"></div>
      <ul class="w"></ul>
      <div class="r"><button class="p" data-a="back">Back to work</button><button class="s" data-a="allow">It's for my task</button></div>
    </div>`;
    root.querySelector(".t").textContent = off ? `This doesn't look like “${d.task}”.` : `Is this for “${d.task}”?`;
    const ul = root.querySelector(".w");
    for (const why of d.reasons || []) { const li = document.createElement("li"); li.textContent = why; ul.append(li); }
    root.addEventListener("click", async (e) => {
      const a = e.target?.dataset?.a;
      if (!a || !e.isTrusted) return;
      host$.remove(); host$ = null;
      if (a === "allow") await chrome.runtime.sendMessage({ type: "context:allow", host: host(), path: page().path, scope: "page" });
      if (a === "back") await chrome.runtime.sendMessage({ type: "context:back" });
    });
    document.documentElement.append(host$);
    if (!off) setTimeout(() => { host$?.remove(); host$ = null; }, 20000);
  }

  // SPA navigation (YouTube, Reddit, X…) doesn't reload the page.
  setInterval(() => {
    if (location.href !== url) {
      url = location.href; since = Date.now(); scrollPx = 0; clicks = 0; keys = 0; windowStart = Date.now();
      host$?.remove(); host$ = null;
      setTimeout(() => report("navigate"), 1500); // let the title update
    }
  }, 1000);
  setInterval(() => { if (active || Math.random() < 0.34) report("tick"); }, 10000); // idle pages check in every ~30 s
  // The Bodi agent can ask what this page is about (same few fields as above, nothing more).
  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (sender.id !== chrome.runtime.id || m?.type !== "bodi:page") return false;
    reply(page()); return false;
  });
  report("load");
})();
