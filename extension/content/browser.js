// Bodi's hands on a web page. Runs in Chrome's isolated content-script world in the top-level document,
// and does nothing until the Bodi agent (lib/tools.js) asks. It can list what is on the page, click,
// type, choose options, press keys, scroll (the page or an inner pane, including infinite feeds),
// read the visible words and find text. Element refs ("e12") stay the same for an element while it
// exists, so the agent can scroll, look again and still use what it saw earlier.
// Never types into password or payment fields, and never reports what is typed in them.
(() => {
  // After an extension update the old copy of this script is orphaned; only a live copy counts.
  if (window.__bodiBrowser?.()) return;
  window.__bodiBrowser = () => { try { return !!chrome.runtime?.id; } catch { return false; } };

  // ---------- refs ----------
  const refs = new Map();       // "e12" → WeakRef(element)
  const refIds = new WeakMap(); // element → "e12"
  let nextRef = 1;
  function refOf(el) {
    let r = refIds.get(el);
    if (!r) {
      if (refs.size > 6000) refs.clear();
      r = "e" + nextRef++;
      refIds.set(el, r);
      refs.set(r, new WeakRef(el));
    }
    return r;
  }
  const byRef = (r) => { const el = refs.get(String(r))?.deref(); return el?.isConnected ? el : null; };

  // ---------- helpers ----------
  const clip = (v, n = 100) => (v == null ? "" : String(v)).replace(/\s+/g, " ").trim().slice(0, n);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Hidden tabs draw no frames, so requestAnimationFrame never fires there: never wait on it alone.
  const FRAME_WAIT_MS = 120;
  const frames = () => new Promise((r) => {
    const t = setTimeout(r, FRAME_WAIT_MS);
    requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); r(); }));
  });
  // Paint the agent cursor at the same viewport coordinates used by its page action.
  let cursor, arrow, pulse, cursorTimer;
  const captures = new Map();
  function makeCursor() {
    document.querySelector("bodi-agent-cursor")?.remove();
    cursor = document.createElement("bodi-agent-cursor");
    const root = cursor.attachShadow({ mode: "closed" });
    const style = new CSSStyleSheet();
    style.replaceSync(`
      :host { all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483646 !important; pointer-events: none !important; }
      .arrow { position: absolute; top: 0; left: 0; width: 25px; height: 30px; opacity: 0; pointer-events: none;
        transition: transform 160ms cubic-bezier(.2,.8,.2,1), opacity 110ms ease; }
      .arrow.on { opacity: 1; }
      svg { position: absolute; inset: -3px; overflow: visible; filter: drop-shadow(0 2px 3px #102558a0); }
      i { position: absolute; border: 2px solid #2686ff; border-radius: 50%; inset: -9px auto auto -9px; width: 20px; height: 20px; opacity: 0; }
      @media (prefers-reduced-motion: reduce) { .arrow { transition: none; } }
    `);
    root.adoptedStyleSheets = [style];
    arrow = document.createElement("div");
    arrow.className = "arrow";
    pulse = document.createElement("i");
    const ns = "http://www.w3.org/2000/svg";
    const icon = document.createElementNS(ns, "svg");
    icon.setAttribute("viewBox", "0 0 25 30");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", "M3 3L22 16L13.8 17.1L10.1 25.5Z");
    path.setAttribute("fill", "#2686ff");
    path.setAttribute("stroke", "#f4faff");
    path.setAttribute("stroke-width", "2");
    path.setAttribute("stroke-linejoin", "round");
    icon.append(path);
    arrow.append(pulse, icon);
    root.append(arrow);
    cursor.setAttribute("aria-hidden", "true");
    document.documentElement.append(cursor);
  }

  async function showPointer(x, y, action) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || document.visibilityState !== "visible" || captures.size) return;
    if (!cursor?.isConnected) makeCursor();
    const wasVisible = arrow.classList.contains("on");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    arrow.style.transform = `translate(${Math.max(0, Math.min(innerWidth - 1, x))}px,${Math.max(0, Math.min(innerHeight - 1, y))}px)`;
    if (!wasVisible) await frames();
    arrow.classList.add("on");
    clearTimeout(cursorTimer);
    cursorTimer = setTimeout(() => arrow.classList.remove("on"), 950);
    if (action === "click") {
      if (!reduced) await sleep(wasVisible ? 160 : 120);
      pulse.getAnimations().forEach(animation => animation.cancel());
      pulse.animate(
        reduced ? [{ opacity: .85 }, { opacity: 0 }] : [{ opacity: .9, transform: "scale(.65)" }, { opacity: 0, transform: "scale(1.8)" }],
        { duration: reduced ? 200 : 400, easing: "ease-out" },
      );
    }
  }

  async function pageSurface({ id, mode }) {
    if (typeof id !== "string") return { ok: false };
    clearTimeout(captures.get(id));
    captures.delete(id);
    globalThis.__bodiPet?.hold(id, mode);
    if (mode === "capture") {
      arrow?.classList.remove("on");
      if (cursor) cursor.style.visibility = "hidden";
      captures.set(id, setTimeout(() => {
        captures.delete(id);
        if (cursor && !captures.size) cursor.style.visibility = "";
      }, 45_000));
      // A hidden overlay must have painted before Chrome captures this tab.
      await frames();
    }
    if (cursor) cursor.style.visibility = captures.size ? "hidden" : "";
    return { ok: true };
  }

  const KEEP_PARAMS = ["v", "list", "t", "search_query", "q", "query", "p", "page", "id"];
  function publicUrl(href) {
    try {
      const u = new URL(href, location.href);
      if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
      const keep = new URLSearchParams();
      for (const k of KEEP_PARAMS) { const v = u.searchParams.get(k); if (v) keep.set(k, v.slice(0, 80)); }
      const q = keep.toString();
      return (u.origin + u.pathname).slice(0, 160) + (q ? "?" + q : "");
    } catch { return null; }
  }
  function visible(el) {
    if (!el?.isConnected) return false;
    if (!el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  }
  function inView(el) {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  }
  const SENSITIVE = /pass(word|code)?|pwd|otp|one.?time|cc-|card|cvc|cvv|csc|iban|ssn|social.?security|routing|account.?num|pin\b/i;
  function sensitive(el) {
    if (el instanceof HTMLInputElement && el.type === "password") return true;
    const hints = [el.getAttribute("autocomplete"), el.getAttribute("name"), el.id, el.getAttribute("aria-label"), el.getAttribute("placeholder")].filter(Boolean).join(" ");
    return SENSITIVE.test(hints);
  }

  const CORE = "a[href], button, input:not([type=hidden]), textarea, select, summary, [contenteditable=''], [contenteditable=true], [contenteditable=plaintext-only], " +
    "[role=button], [role=link], [role=tab], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=option], [role=checkbox], " +
    "[role=radio], [role=switch], [role=treeitem], [role=combobox], [role=textbox], [role=searchbox], [role=slider], [role=spinbutton]";
  const LOOSE = "[role=row], [role=gridcell], [role=listitem][tabindex], [onclick], [tabindex]:not([tabindex='-1']), [jsaction*='click'], [data-tooltip]";

  function nameOf(el) {
    const aria = clip(el.getAttribute("aria-label"));
    if (aria) return aria;
    const by = el.getAttribute("aria-labelledby");
    if (by) { const t = clip(by.split(/\s+/).map((id) => document.getElementById(id)?.innerText || "").join(" ")); if (t) return t; }
    if (el.labels?.length) { const t = clip([...el.labels].map((l) => l.innerText).join(" ")); if (t) return t; }
    if (el instanceof HTMLInputElement && /^(button|submit|reset)$/.test(el.type)) return clip(el.value) || el.type;
    const text = clip(el.innerText || el.textContent, 140);
    if (text) return text;
    return clip(el.getAttribute("placeholder")) || clip(el.getAttribute("title")) || clip(el.getAttribute("data-tooltip")) ||
      clip(el.querySelector("img[alt]")?.alt) || clip(el.querySelector("[title]")?.getAttribute("title")) || clip(el.getAttribute("name"));
  }

  function kindOf(el) {
    const role = el.getAttribute("role");
    if (el instanceof HTMLAnchorElement || role === "link") return "link";
    if (el instanceof HTMLTextAreaElement) return "textarea";
    if (el instanceof HTMLSelectElement) return "select";
    if (el instanceof HTMLInputElement) {
      const t = el.type;
      if (t === "checkbox" || t === "radio") return t;
      if (/^(button|submit|reset|image)$/.test(t)) return "button";
      return t === "text" ? "input" : `input:${t}`;
    }
    if (el.isContentEditable || role === "textbox" || role === "searchbox") return "editor";
    if (el.matches("summary")) return "disclosure";
    if (role === "combobox") return "combobox";
    if (role && /^(tab|option|checkbox|radio|switch|treeitem|menuitem|menuitemcheckbox|menuitemradio|slider|row|gridcell)$/.test(role)) return role;
    if (el instanceof HTMLButtonElement || role === "button") return "button";
    return "clickable";
  }

  function describe(el) {
    if (el.matches(":disabled") || el.closest("[inert], [aria-hidden=true]") || !visible(el)) return null;
    const kind = kindOf(el);
    const name = nameOf(el);
    const typeable = /^(input|textarea|editor|combobox)/.test(kind);
    if (!name && !typeable) return null;
    const out = { ref: refOf(el), kind, name: name || "(unlabelled field)" };
    if (kind === "link") {
      const href = el.href ? publicUrl(el.href) : null;
      if (href) out.href = href;
      if (el.target === "_blank") out.newTab = true;
    }
    if (typeable || kind === "select") {
      if (sensitive(el)) out.sensitive = true;
      else {
        const v = kind === "select" ? el.selectedOptions?.[0]?.text : "value" in el ? el.value : el.innerText;
        if (v) out.value = clip(v, 80);
      }
      if (el.getAttribute("placeholder") && out.name !== clip(el.getAttribute("placeholder"))) out.placeholder = clip(el.getAttribute("placeholder"), 60);
    }
    if (kind === "select") out.options = [...el.options].slice(0, 12).map((o) => clip(o.text, 40));
    if (/checkbox|radio|switch/.test(kind)) out.checked = el.checked ?? el.getAttribute("aria-checked") === "true";
    if (el.getAttribute("aria-selected") === "true") out.selected = true;
    if (el.getAttribute("aria-expanded")) out.expanded = el.getAttribute("aria-expanded") === "true";
    if (document.activeElement === el) out.focused = true;
    if (!inView(el)) out.offscreen = true;
    return out;
  }

  function candidates() {
    const seen = new Set();
    const list = [];
    for (const el of document.querySelectorAll(CORE)) { seen.add(el); list.push(el); }
    for (const el of document.querySelectorAll(LOOSE)) {
      if (seen.has(el)) continue;
      // Generic clickable containers only count when they hold no real control of their own.
      if (el.querySelector(CORE) || el.closest(CORE)) continue;
      seen.add(el); list.push(el);
    }
    // Shadow roots one level down (many modern apps), best effort.
    for (const host of document.querySelectorAll("*")) {
      if (!host.shadowRoot || list.length > 4000) continue;
      for (const el of host.shadowRoot.querySelectorAll(CORE)) if (!seen.has(el)) { seen.add(el); list.push(el); }
    }
    return list.sort((a, b) => (a === b ? 0 : a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  }

  // ---------- scrolling ----------
  function scrollable(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    if (el.scrollHeight <= el.clientHeight + 20 || el.clientHeight < 120) return false;
    const oy = getComputedStyle(el).overflowY;
    return oy === "auto" || oy === "scroll" || oy === "overlay";
  }
  function pageScrolls() {
    const se = document.scrollingElement || document.documentElement;
    if (se.scrollHeight <= innerHeight + 20) return false;
    const o = getComputedStyle(document.body).overflowY, h = getComputedStyle(document.documentElement).overflowY;
    return o !== "hidden" && h !== "hidden";
  }
  /** The thing that actually scrolls: the page, or the biggest visible inner pane (Gmail, Drive, Docs, chat apps). */
  function mainScroller() {
    if (pageScrolls()) return null;
    let best = null, bestArea = 0;
    for (const el of document.querySelectorAll("div, main, section, article, ul, ol, [role=main], [role=feed], [role=grid], [role=list]")) {
      if (!scrollable(el)) continue;
      const r = el.getBoundingClientRect();
      const area = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
      if (area > bestArea) { best = el; bestArea = area; }
    }
    return best;
  }
  function scrollerFor(el) {
    for (let p = el; p; p = p.parentElement) if (scrollable(p)) return p;
    return null;
  }
  function position(sc) {
    const top = sc ? sc.scrollTop : scrollY;
    const height = sc ? sc.scrollHeight : (document.scrollingElement || document.documentElement).scrollHeight;
    const view = sc ? sc.clientHeight : innerHeight;
    const max = Math.max(0, height - view);
    return { top: Math.round(top), height: Math.round(height), viewport: Math.round(view), percent: max ? Math.round((top / max) * 100) : 100, atTop: top <= 2, atBottom: top >= max - 4, pane: !!sc };
  }

  /** Words currently on screen, top to bottom. */
  function visibleText(max = 1500, within = null) {
    const root = within || document.body;
    if (!root) return "";
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (!n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const p = n.parentElement;
        if (!p || p.closest("script, style, noscript, template, [aria-hidden=true]")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const cache = new Map();
    let out = "", last = null;
    for (let n = walker.nextNode(); n && out.length < max; n = walker.nextNode()) {
      const p = n.parentElement;
      let ok = cache.get(p);
      if (ok === undefined) {
        const r = p.getBoundingClientRect();
        ok = r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && p.checkVisibility({ checkVisibilityCSS: true });
        cache.set(p, ok);
      }
      if (!ok) continue;
      const block = p.closest("p, li, h1, h2, h3, h4, h5, h6, td, th, div, section, article, a, button, label, span");
      out += (last && block !== last ? "\n" : " ") + n.nodeValue.replace(/\s+/g, " ").trim();
      last = block;
    }
    return out.replace(/\n{2,}/g, "\n").replace(/[ \t]+/g, " ").trim().slice(0, max);
  }

  async function scroll({ direction = "down", amount = 1, to, ref }) {
    const target = ref ? byRef(ref) : null;
    if (ref && !target) return { ok: false, error: "That element is gone. Inspect the page again." };
    if (target && !scrollable(target)) {
      // A normal element: bring it into view. A scrollable pane: scroll inside it (below).
      target.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      await frames();
      const p = point(target);
      void showPointer(p.x, p.y);
      return { ok: true, summary: "Scrolled the element into view.", position: position(scrollerFor(target)), visibleText: visibleText(1200) };
    }
    const sc = target || mainScroller();
    const se = document.scrollingElement || document.documentElement;
    const before = position(sc);
    const where = sc?.getBoundingClientRect();
    void showPointer(where ? where.left + where.width / 2 : innerWidth / 2, where ? where.top + where.height / 2 : innerHeight / 2);
    const view = sc ? sc.clientHeight : innerHeight;
    const step = Math.round(view * 0.85 * Math.min(10, Math.max(0.25, Number(amount) || 1)));
    const setTop = (y) => (sc ? sc.scrollTo({ top: y, behavior: "instant" }) : window.scrollTo({ top: y, behavior: "instant" }));
    if (to === "top") setTop(0);
    else if (to === "bottom") setTop((sc || se).scrollHeight);
    else setTop((sc ? sc.scrollTop : scrollY) + (direction === "up" ? -step : step));
    // Infinite feeds (YouTube, Reddit, X) load more when you reach the end; give them a moment.
    await frames();
    await sleep(450);
    let after = position(sc);
    if (direction !== "up" && to !== "top" && after.atBottom) {
      for (let i = 0; i < 8 && position(sc).height <= before.height; i++) await sleep(250);
      after = position(sc);
    }
    const moved = after.top - before.top;
    const grew = after.height > before.height;
    return {
      ok: true,
      summary: moved === 0 && !grew ? `Already at the ${to === "top" || direction === "up" ? "top" : "bottom"}.` : `Scrolled ${moved < 0 ? "up" : "down"}${grew ? " and more content loaded" : ""}.`,
      moved, moreLoaded: grew, position: after, visibleText: visibleText(1500),
    };
  }

  // ---------- inspect ----------
  function inspect({ query, linkHost, offset = 0, limit = 40, viewportOnly }) {
    const terms = clip(query, 200).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    const host = linkHost ? String(linkHost).toLowerCase() : "";
    const items = [];
    const byHref = new Map();
    for (const el of candidates()) {
      if (viewportOnly && !inView(el)) continue;
      const d = describe(el);
      if (!d) continue;
      if (host) {
        if (!d.href) continue;
        const h = new URL(d.href).hostname;
        if (h !== host && !h.endsWith("." + host)) continue;
      }
      if (terms.length) {
        const hay = (d.name + " " + (d.href || "") + " " + (d.placeholder || "")).toLowerCase();
        if (!terms.every((t) => hay.includes(t))) continue;
      }
      // YouTube & co. link the thumbnail and the title to the same place: keep the best-named one.
      if (d.href) {
        const prev = byHref.get(d.href);
        if (prev) { if (d.name.length > prev.name.length && prev.name !== d.name) Object.assign(prev, { ref: d.ref, name: d.name }); continue; }
        byHref.set(d.href, d);
      }
      items.push(d);
    }
    const start = Math.max(0, Math.min(items.length, Math.floor(offset) || 0));
    const max = Math.min(80, Math.max(5, Math.floor(limit) || 40));
    const controls = [];
    let budget = 6000;
    for (const d of items.slice(start, start + max)) {
      budget -= JSON.stringify(d).length + 1;
      if (budget < 0) break;
      controls.push(d);
    }
    const headings = [...new Set([...document.querySelectorAll("h1, h2, h3, [role=heading]")]
      .filter((h) => visible(h)).map((h) => clip(h.innerText, 90)).filter(Boolean))].slice(0, 8);
    const next = start + controls.length;
    return {
      ok: true, title: clip(document.title, 120), url: publicUrl(location.href), headings,
      scroll: position(mainScroller()), total: items.length, offset: start, controls,
      ...(next < items.length && { more: items.length - next, nextOffset: next }),
      ...(document.activeElement && document.activeElement !== document.body && { focused: describe(document.activeElement)?.ref }),
    };
  }

  // ---------- acting ----------
  function point(el) {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + Math.min(r.height / 2, 20)) };
  }
  function mouse(el, type, { x, y }, detail = 1) {
    const init = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0, buttons: /down/.test(type) ? 1 : 0, detail };
    const Ev = type.startsWith("pointer") ? PointerEvent : MouseEvent;
    el.dispatchEvent(new Ev(type, type.startsWith("pointer") ? { ...init, pointerId: 1, pointerType: "mouse", isPrimary: true } : init));
  }
  async function prepare(ref) {
    const el = byRef(ref);
    if (!el) return { error: "That element is gone or the page changed. Inspect the page again." };
    if (!visible(el)) return { error: "That element is hidden right now. Scroll or inspect again." };
    if (!inView(el)) { el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }); await frames(); }
    return { el };
  }

  async function click({ ref, double }) {
    const { el, error } = await prepare(ref);
    if (error) return { ok: false, error };
    const d = describe(el) || { kind: kindOf(el), name: nameOf(el) };
    if (d.kind === "select") return { ok: false, error: "That is a dropdown. Use select_option with the option text." };
    const p = point(el);
    await showPointer(p.x, p.y, "click");
    // Hit the element the user would actually hit at that point (covers wrappers that own the click handler).
    let hit = document.elementFromPoint(p.x, p.y);
    if (!hit || !(el === hit || el.contains(hit) || hit.contains(el))) hit = el;
    for (const t of ["pointerover", "pointerenter", "mouseover", "pointerdown", "mousedown"]) mouse(hit, t, p);
    if (typeof el.focus === "function") el.focus({ preventScroll: true });
    for (const t of ["pointerup", "mouseup"]) mouse(hit, t, p);
    el.click();
    if (double) {
      for (const t of ["mousedown", "mouseup"]) mouse(hit, t, p, 2);
      el.click();
      mouse(hit, "dblclick", p, 2);
    }
    return { ok: true, summary: `${double ? "Double-clicked" : "Clicked"} “${clip(d.name, 70)}”.`, kind: d.kind, ...(d.href && { href: d.href }) };
  }

  const nativeSetter = (el) => Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")?.set;
  function editable(el) {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el;
    if (el.isContentEditable) return el;
    const inner = el.querySelector("input:not([type=hidden]), textarea, [contenteditable=''], [contenteditable=true]");
    return inner || (el.getAttribute("role") === "textbox" || el.getAttribute("role") === "searchbox" || el.getAttribute("role") === "combobox" ? el : null);
  }

  /** Focus a field (and select its contents when clearing) so the next keystrokes land there. */
  async function focusField({ ref, clear }) {
    const { el: picked, error } = await prepare(ref);
    if (error) return { ok: false, error };
    const el = editable(picked);
    if (!el) return { ok: false, error: "That element doesn't take text. Inspect the page and pick an input, search box or editor." };
    if (sensitive(el)) return { ok: false, error: "Bodi doesn't type into password, payment or security-code fields. Ask the user to fill that in." };
    if (el instanceof HTMLInputElement && /^(checkbox|radio|file|range|color|submit|button|image|reset)$/.test(el.type)) return { ok: false, error: "That input doesn't take typed text." };
    const p = point(el);
    void showPointer(p.x, p.y);
    el.focus();
    if (clear) {
      if ("select" in el && typeof el.select === "function") el.select();
      else { const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
    } else if (el.isContentEditable) {
      const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    } else if ("setSelectionRange" in el) {
      try { el.setSelectionRange(el.value.length, el.value.length); } catch { /* some input types */ }
    }
    return { ok: true, ref: refOf(el), plain: !el.isContentEditable && !(el.getAttribute("role") && !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) };
  }

  /** Type without a debugger: set the value the way frameworks notice, or insert into an editor. */
  function insertDom({ ref, text, clear }) {
    const el = byRef(ref) || document.activeElement;
    if (!el || el === document.body) return { ok: false, error: "No field is focused." };
    if (sensitive(el)) return { ok: false, error: "Bodi doesn't type into password or payment fields." };
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      const next = (clear ? "" : el.value) + text;
      el.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertText", data: text }));
      nativeSetter(el)?.call(el, next);
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return { ok: el.value === next, value: clip(el.value, 120) };
    }
    el.focus();
    const ok = document.execCommand("insertText", false, text);
    return { ok, value: clip(el.innerText, 120) };
  }

  function fieldValue({ ref }) {
    const el = byRef(ref) || document.activeElement;
    if (!el || sensitive(el)) return { ok: true, value: null };
    return { ok: true, value: clip("value" in el && typeof el.value === "string" ? el.value : el.innerText, 160) };
  }

  /** Without a debugger, only form submits and a few keys can be done for real. */
  function keyDom({ ref, key }) {
    const el = (ref && byRef(ref)) || document.activeElement || document.body;
    const k = String(key);
    const init = { key: k.length === 1 ? k : k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, bubbles: true, cancelable: true, composed: true };
    const down = el.dispatchEvent(new KeyboardEvent("keydown", init));
    if (k.length === 1) el.dispatchEvent(new KeyboardEvent("keypress", init));
    el.dispatchEvent(new KeyboardEvent("keyup", init));
    if (!down) return { ok: true, summary: `Pressed ${k}.` };
    if (k === "Enter") {
      const form = el.form || el.closest?.("form");
      if (form) { form.requestSubmit ? form.requestSubmit() : form.submit(); return { ok: true, summary: "Pressed Enter and submitted the form." }; }
      if (el.matches?.("a[href], button, [role=button], [role=link], summary")) { el.click(); return { ok: true, summary: "Pressed Enter." }; }
    }
    const scrolls = { PageDown: 0.9, " ": 0.9, PageUp: -0.9, ArrowDown: 0.15, ArrowUp: -0.15 };
    if (k in scrolls || k === "Home" || k === "End") {
      const sc = mainScroller();
      const box = sc || window;
      const view = sc ? sc.clientHeight : innerHeight;
      if (k === "Home") box.scrollTo({ top: 0, behavior: "instant" });
      else if (k === "End") box.scrollTo({ top: (sc || document.scrollingElement).scrollHeight, behavior: "instant" });
      else box.scrollBy({ top: view * scrolls[k], behavior: "instant" });
    }
    if (k === "Escape") document.activeElement?.blur?.();
    return { ok: true, summary: `Pressed ${k}.`, synthetic: true };
  }

  async function selectOption({ ref, option }) {
    const { el, error } = await prepare(ref);
    if (error) return { ok: false, error };
    const want = clip(option, 120).toLowerCase();
    if (el instanceof HTMLSelectElement) {
      const opt = [...el.options].find((o) => o.text.trim().toLowerCase() === want || o.value.toLowerCase() === want) ||
        [...el.options].find((o) => o.text.toLowerCase().includes(want));
      if (!opt) return { ok: false, error: `No option like “${option}”. Options: ${[...el.options].slice(0, 15).map((o) => clip(o.text, 30)).join(", ")}` };
      el.focus();
      const p = point(el);
      await showPointer(p.x, p.y, "click");
      el.value = opt.value;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return { ok: true, summary: `Chose “${clip(opt.text, 60)}”.` };
    }
    return { ok: false, error: "That isn't a standard dropdown. Click it to open the menu, inspect the page, then click the option." };
  }

  // ---------- reading ----------
  function mainRoot() {
    const cands = [...document.querySelectorAll("main, [role=main], article, #content, #main")].filter(visible);
    let best = null, len = 0;
    for (const c of cands) { const l = (c.innerText || "").length; if (l > len) { best = c; len = l; } }
    return best && len > 400 ? best : document.body;
  }
  function pageText({ offset = 0, maxChars = 4000, find, viewportOnly, scrollToMatch = true }) {
    const max = Math.min(8000, Math.max(500, Number(maxChars) || 4000));
    if (viewportOnly) return { ok: true, title: clip(document.title, 120), url: publicUrl(location.href), text: visibleText(max), scroll: position(mainScroller()) };
    const root = mainRoot();
    const text = (root.innerText || "").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
    if (find) {
      const needle = clip(find, 120).toLowerCase();
      const lower = text.toLowerCase();
      const hits = [];
      for (let i = lower.indexOf(needle); i >= 0 && hits.length < 8; i = lower.indexOf(needle, i + needle.length)) {
        hits.push({ at: i, snippet: text.slice(Math.max(0, i - 220), i + needle.length + 220).replace(/\n/g, " ") });
      }
      let scrolled = false;
      if (hits.length && scrollToMatch) scrolled = scrollToText(needle);
      return { ok: true, title: clip(document.title, 120), find, matches: hits.length, snippets: hits, scrolledToFirst: scrolled, length: text.length,
        ...(hits.length ? {} : { note: "No exact match. Try fewer words, scroll for more content, or read the text." }) };
    }
    const start = Math.max(0, Math.floor(offset) || 0);
    const chunk = text.slice(start, start + max);
    return { ok: true, title: clip(document.title, 120), url: publicUrl(location.href), length: text.length, offset: start, text: chunk,
      ...(start + max < text.length && { nextOffset: start + max }), scroll: position(mainScroller()) };
  }
  function scrollToText(needle) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = n.nodeValue.toLowerCase().indexOf(needle);
      if (i < 0 || !n.parentElement || !visible(n.parentElement)) continue;
      n.parentElement.scrollIntoView({ block: "center", behavior: "instant" });
      try {
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, Math.min(n.nodeValue.length, i + needle.length));
        const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      } catch { /* highlight is a nicety */ }
      return true;
    }
    return false;
  }

  async function waitFor({ text, ms = 3000 }) {
    const until = Date.now() + Math.min(15000, Math.max(200, Number(ms) || 3000));
    const needle = clip(text, 120).toLowerCase();
    while (Date.now() < until) {
      if (needle && (document.body?.innerText || "").toLowerCase().includes(needle)) return { ok: true, found: true, summary: `“${text}” appeared.` };
      await sleep(250);
    }
    return needle ? { ok: true, found: false, summary: `“${text}” didn't appear yet.` } : { ok: true, summary: "Waited." };
  }

  const handlers = {
    "bodi:inspect": inspect,
    "bodi:activate": click,
    "bodi:click": click,
    "bodi:scroll": scroll,
    "bodi:text": pageText,
    "bodi:focus-field": focusField,
    "bodi:insert": insertDom,
    "bodi:value": fieldValue,
    "bodi:key": keyDom,
    "bodi:select": selectOption,
    "bodi:wait": waitFor,
    "bodi:surface": pageSurface,
    "bodi:point": async ({ ref }) => {
      const { el, error } = await prepare(ref);
      if (error) return { ok: false, error };
      const p = point(el);
      await showPointer(p.x, p.y, "click");
      return { ok: true, ...p, dpr: devicePixelRatio };
    },
    "bodi:focus": async ({ ref }) => {
      const { el, error } = await prepare(ref);
      if (error) return { ok: false, error };
      const p = point(el);
      void showPointer(p.x, p.y);
      if (typeof el.focus === "function") el.focus();
      return { ok: true };
    },
    "bodi:where": () => ({ ok: true, position: position(mainScroller()), width: innerWidth, height: innerHeight, url: publicUrl(location.href), visibleText: visibleText(1500) }),
    "bodi:ping": () => ({ ok: true }),
  };
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (!window.__bodiBrowser() || sender.id !== chrome.runtime.id) return false;
    const fn = handlers[message?.type];
    if (!fn) return false;
    Promise.resolve().then(() => fn(message)).then(respond, (e) => respond({ ok: false, error: clip(e?.message || e, 200) }));
    return true;
  });
})();
