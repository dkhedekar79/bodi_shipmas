// Bodi context reader. Runs on web pages but stays idle unless a focus session is active.
// Reads what the page is about (title, search query, video channel, first heading) and how it's
// being used (scroll speed, number of clicks and key presses, time on page). Never reads what you
// type, form fields, cookies or page content beyond those few fields. Reports go only to the Bodi
// service worker in this browser, which decides whether the page fits your current task.
(() => {
  const connected = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  if (window.top !== window || !connected() || (typeof window.__bodiContext === "function" && window.__bodiContext())) return;
  window.__bodiContext = connected;
  document.querySelector("bodi-floating-pet")?.remove(); // Remove the widget from an older Chrome build.
  const lifecycle = new AbortController();
  const signal = lifecycle.signal;
  const send = async message => {
    if (!connected()) return null;
    try { return await chrome.runtime.sendMessage(message); }
    catch { return null; }
  };

  // Bodi website bridge: on Bodi's own site (and local dev), mark that the extension is installed
  // and let the site open Bodi Vision or edit this extension's blocking settings. Pairing is checked again in the service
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
      if (!connected() || e.source !== window || e.origin !== location.origin) return;
      const d = e.data;
      if (!d || d.source !== "bodi-site") return;
      const answer = (result) => window.postMessage({ source: "bodi-extension", id: d.id, ...result }, location.origin);
      try {
        if (d.type === "open_studio") { const r = await send({ type: "open-studio" }); answer({ ok: !!r?.ok }); }
        else if (d.type === "open_vision") { const r = await send({ type: "open-vision" }); answer({ ok: !!r?.ok }); }
        // The site just queued a request (lock-in chat): pick it up now instead of on the 30 s alarm.
        else if (d.type === "sync_session") { const r = await send({ type: "sync-session" }); answer({ ok: !!r?.ok }); }
        else if (d.type === "poll") { const r = await send({ type: "poll-now" }); answer({ ok: !!r?.ok }); }
        // Bodi Vision on the website: camera state, check-ins and calibration go to this extension.
        else if (d.type === "vision_status") {
          const r = await send({ type: "vision:status", active: !!d.active, state: String(d.state || "").slice(0, 40) });
          answer({ ok: !!r?.ok });
        }
        else if (d.type === "vision_trigger") {
          const r = await send({ type: "vision:trigger", kind: d.kind === "drift" ? "drift" : "phone", confidence: Number(d.confidence) || 0, duration: Number(d.duration) || 0,
            settings: { notify: d.settings?.notify !== false, sendEvents: d.settings?.sendEvents !== false } });
          answer({ ok: !!r?.ok, data: r?.data });
        }
        else if (d.type === "vision_presence") {
          const r = await send({ type: "vision:presence", looking: d.looking === true, phone: d.phone === true });
          answer({ ok: !!r?.ok });
        }
        else if (d.type === "vision_calibrated") { const r = await send({ type: "vision:calibrated" }); answer({ ok: !!r?.ok }); }
        // Settings page: read or change blocking rules kept in this extension.
        else if (d.type === "get_settings") { const r = await send({ type: "settings:get" }); answer({ ok: !!r?.ok, data: r?.data, error: r?.ok ? undefined : r?.message }); }
        else if (d.type === "set_settings" && d.settings && typeof d.settings === "object") {
          const v = d.settings;
          const settings = {
            ...(typeof v.smartAI === "boolean" && { smartAI: v.smartAI }),
            ...(typeof v.petEnabled === "boolean" && { petEnabled: v.petEnabled }),
            ...(typeof v.allowText === "string" && { allowText: v.allowText.slice(0, 8000) }),
            ...(typeof v.blockText === "string" && { blockText: v.blockText.slice(0, 8000) }),
          };
          const r = await send({ type: "settings:set", settings });
          answer({ ok: !!r?.ok, data: r?.data, error: r?.ok ? undefined : r?.message });
        }
        else if (d.type === "pair" && typeof d.code === "string" && d.code.length <= 64) {
          const r = await send({ type: "pair", code: d.code });
          answer({ ok: !!r?.ok, error: r?.ok ? undefined : r?.message || r?.error || "pairing failed" });
        }
      } catch { answer({ ok: false, error: "Reload Bodi to reconnect Chrome." }); }
    }, { signal });
    // Breaks pause Bodi Vision and bring it back afterwards.
    chrome.runtime.onMessage.addListener((m, sender, reply) => {
      if (!connected() || sender.id !== chrome.runtime.id || m?.type !== "vision:control") return false;
      window.postMessage({ source: "bodi-extension", type: "vision_control", action: m.action }, location.origin);
      reply({ ok: true });
      return false;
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

  addEventListener("scroll", () => { scrollPx += Math.abs(window.scrollY - lastY); lastY = window.scrollY; }, { passive: true, signal });
  addEventListener("wheel", (e) => { if (window.scrollY === lastY) scrollPx += Math.abs(e.deltaY); }, { passive: true, signal }); // feeds that scroll inner panes
  addEventListener("click", () => { clicks++; }, { capture:true, signal });
  addEventListener("keydown", () => { keys++; }, { capture:true, signal }); // counts only; never which key

  async function report(reason) {
    let r;
    try { r = await send({ type: "context:page", reason, page: page(), behaviour: behaviour() }); } catch { return; }
    const d = r?.data;
    active = !!d?.active;
    if (!active || !d.show) return;
    if (d.show === "ask" && lastAsked === location.href) return;
    lastAsked = location.href;
    banner(d);
  }

  chrome.runtime.onMessage.addListener((message, sender) => {
    if (connected() && sender.id === chrome.runtime.id && message?.type === "bodi:review-focus") void report("lock-in");
  });

  // ---------- in-page question (shadow DOM so the site can't style or read it) ----------
  let host$ = null;
  function banner(d) {
    host$?.remove();
    host$ = document.createElement("div");
    host$.style.cssText = "position:fixed;z-index:2147483647;right:20px;bottom:20px;";
    const root = host$.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>
      .b{font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f8fbff;background:#091322fa;border-radius:22px;padding:19px;box-sizing:border-box;width:min(360px,90vw);overflow-wrap:anywhere;box-shadow:0 0 0 1px #c8deff42,0 18px 60px #0007}
      .t{font-weight:600;margin-bottom:4px} .w{color:#cdd9ea;font-size:12.5px;margin:6px 0 12px} .w li{margin-left:16px}
      .r{display:flex;gap:8px;flex-wrap:wrap} button{font:600 13px system-ui;border:0;border-radius:22px;height:34px;padding:0 12px;cursor:pointer}
      .p{background:white;color:#061121} .s{background:#ffffff16;color:white} .x{position:absolute;top:8px;right:10px;background:none;color:#cdd9ea;height:auto;padding:4px}
      .e{font:500 10.5px ui-monospace,monospace;letter-spacing:.08em;text-transform:uppercase;color:#b6e4ff}
    </style>
    <div class="b" role="dialog" aria-label="Bodi">
      <button class="x" data-a="close" aria-label="Dismiss">✕</button>
      <div class="e">Bodi · quick check</div>
      <div class="t"></div>
      <ul class="w"></ul>
      <div class="r"><button class="p" data-a="back">Back to work</button><button class="s" data-a="allow">It's for my task</button></div>
    </div>`;
    root.querySelector(".t").textContent = `Is this for “${d.task}”?`;
    const ul = root.querySelector(".w");
    for (const why of d.reasons || []) { const li = document.createElement("li"); li.textContent = why; ul.append(li); }
    root.addEventListener("click", async (e) => {
      const a = e.target?.dataset?.a;
      if (!a || !e.isTrusted) return;
      host$.remove(); host$ = null;
      if (a === "allow") await send({ type: "context:allow", host: host(), path: page().path, scope: "page" });
      if (a === "back") await send({ type: "context:back" });
    });
    document.documentElement.append(host$);
    setTimeout(() => { host$?.remove(); host$ = null; }, 20000);
  }

  // SPA navigation (YouTube, Reddit, X…) doesn't reload the page.
  const navigation = setInterval(() => {
    if (!connected()) {
      clearInterval(navigation);
      clearInterval(checks);
      lifecycle.abort();
      host$?.remove();
      approval$?.remove();
      return;
    }
    if (location.href !== url) {
      url = location.href; since = Date.now(); scrollPx = 0; clicks = 0; keys = 0; windowStart = Date.now();
      host$?.remove(); host$ = null;
      setTimeout(() => report("navigate"), 1500); // let the title update
    }
  }, 1000);
  const checks = setInterval(() => { if (active || Math.random() < 0.34) report("tick"); }, 10000); // idle pages check in every ~30 s
  // The Bodi agent can ask what this page is about (same few fields as above, nothing more).
  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (!connected() || sender.id !== chrome.runtime.id) return false;
    if (m?.type === "bodi:approval") { showApproval(m.approval); return false; }
    if (m?.type !== "bodi:page") return false;
    reply(page()); return false;
  });
  // Bodi asks before closing tabs. The same card shows on every open tab until it's answered
  // anywhere (here, another tab, the toolbar popup or the notification) or runs out of time.
  let approval$ = null;
  function showApproval(a) {
    if (approval$?.id === a?.id) return;
    approval$?.remove();
    approval$ = null;
    if (!a?.id || !(a.expiresAt > Date.now())) return;
    const host = document.createElement("div");
    host.setAttribute("data-bodi-approval", "");
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>
      :host { all:initial; position:fixed; z-index:2147483647; top:18px; left:50%; transform:translateX(-50%); }
      section { font:14px/1.5 "Mona Sans",system-ui,sans-serif; color:#f8fbff; box-sizing:border-box;
        width:min(380px,92vw); background:#091322fa; border:1px solid #f5b30199;
        border-radius:22px; padding:20px; box-shadow:0 18px 60px #0009; }
      strong { font-size:16px } p { color:#cdd9ea; overflow-wrap:anywhere; margin:8px 0 16px; }
      .row { display:flex; gap:8px; align-items:center; }
      button { border:1px solid #ffffff40; color:white; background:transparent; font:inherit;
        font-weight:600; padding:9px 18px; border-radius:24px; cursor:pointer; }
      #approve { background:white; color:#061121 }
      small { margin-left:auto; color:#8fa3bf; font-size:12px; }
    </style><section role="alertdialog" aria-label="Bodi wants to close tabs">
      <strong>Bodi needs your OK</strong><p></p>
      <div class="row"><button id="approve">Yes, close them</button><button id="keep">No, keep them</button><small></small></div>
    </section>`;
    root.querySelector("p").textContent = a.text;
    const left = root.querySelector("small");
    const tick = () => {
      const s = Math.ceil((a.expiresAt - Date.now()) / 1000);
      if (s <= 0) return remove();
      left.textContent = `${s} s`;
    };
    const clock = setInterval(tick, 1000);
    const remove = () => { clearInterval(clock); host.remove(); if (approval$?.id === a.id) approval$ = null; };
    root.addEventListener("click", event => {
      const button = event.target instanceof HTMLButtonElement ? event.target : null;
      if (!event.isTrusted || !button) return;
      void send({ type: "approval:answer", id: a.id, approved: button.id === "approve" });
      remove();
    });
    root.addEventListener("keydown", event => event.stopPropagation());
    tick();
    approval$ = { id: a.id, remove };
    document.documentElement.append(host);
  }
  // A tab opened or reloaded while Bodi is waiting shows the question too.
  void send({ type: "approval:get" }).then(r => { if (r?.ok && r.data) showApproval(r.data); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void report("visible");
  }, { signal });
  report("load");
})();
