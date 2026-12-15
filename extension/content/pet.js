// Bodi floats in the corner of every tab: just the mascot, no badge or backdrop.
// Hover for today's focus and the live timer; click to chat; drag to move it anywhere. "Hide" turns it off in every tab
// and Settings on the Bodi website turns it back on. Runs in Chrome's isolated world with a
// closed shadow root, so pages can't read or restyle it. It has no window.postMessage bridge.
(() => {
  if (globalThis.__bodiPet?.alive()) return;
  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  if (!alive() || window.top !== window) return;
  // The Bodi website shows its own Bodi (with the plan flow), so don't add a second one there.
  if (/^(bodi-shipmas\.vercel\.app|usebodi\.vercel\.app|[a-z0-9-]*bodi[a-z0-9-]*\.netlify\.app|localhost|127\.0\.0\.1)$/.test(location.hostname)) return;

  const host = document.createElement("bodi-floating-pet");
  const root = host.attachShadow({ mode: "closed" });
  const skin = new CSSStyleSheet();
  skin.replaceSync(globalThis.__bodiPetStyles);
  root.adoptedStyleSheets = [skin];

  function element(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }
  const art = name => chrome.runtime.getURL(`art/mood-${name}-256.webp`);
  const portrait = element("img", { className: "mascot", alt: "", draggable: false, src: art("watch") });
  const widget = element("button", { type: "button", className: "widget" }, portrait);
  widget.setAttribute("aria-label", "Chat with Bodi");
  widget.setAttribute("aria-expanded", "false");
  widget.setAttribute("aria-controls", "pet-chat");

  // Hover card: today at a glance.
  const liveTask = element("span", { className: "live-task" });
  const liveTime = element("strong", { className: "live-time" });
  const live = element("div", { className: "live", hidden: true }, liveTask, liveTime);
  const stat = (label) => { const dd = element("dd", { textContent: "…" }); return [element("div", {}, element("dt", { textContent: label }), dd), dd]; };
  const [todayRow, today] = stat("Today");
  const [blocksRow, blocks] = stat("Sessions");
  const [streakRow, streak] = stat("Streak");
  const [focusRow, focus] = stat("Focused");
  focusRow.title = "Share of today's measured focus time you were actually working";
  const card = element("div", { className: "card", hidden: true }, live, element("dl", {}, todayRow, blocksRow, streakRow, focusRow), element("small", { textContent: "Click to chat with Bodi" }));
  card.setAttribute("role", "status");

  const status = element("span", { className: "status" });
  const close = element("button", { className: "header-btn", type: "button", textContent: "✕", title: "Close chat" });
  close.setAttribute("aria-label", "Close Bodi chat");
  const hide = element("button", { className: "header-btn", type: "button", textContent: "Hide", title: "Hide Bodi. Turn it back on in Settings on the Bodi website." });
  const header = element("header", {},
    element("img", { className: "avatar", alt: "", src: art("watch") }),
    element("div", {}, element("span", { className: "name", textContent: "Bodi" }), status), hide, close);
  const transcript = element("div", { className: "chat" });
  transcript.setAttribute("role", "log");
  transcript.setAttribute("aria-label", "Bodi conversation");
  const input = element("input", { placeholder: "Message Bodi…", maxLength: 500, autocomplete: "off" });
  input.setAttribute("aria-label", "Message Bodi");
  const send = element("button", { className: "send", type: "button", textContent: "↑" });
  send.setAttribute("aria-label", "Send message");
  const form = element("div", { className: "compose" }, input, send);
  const connect = element("button", { className: "connect", type: "button", textContent: "Connect to Bodi" });
  const panel = element("section", { className: "panel", id: "pet-chat", hidden: true }, header, transcript, form, connect);
  panel.setAttribute("aria-label", "Bodi chat");

  const pet = element("div", { className: "pet", hidden: true }, panel, card, widget);
  root.append(pet);
  // An extension update can leave a detached runtime's widget in an already-open tab.
  document.querySelector("bodi-floating-pet")?.remove();
  document.documentElement.append(host);

  let state = { enabled: false, paired: false, messages: [], session: null, busy: false, stats: null };
  let pageFocus, lastRender = "", error = "", submitting = false, loading = false, hovering = false;
  let revision = 0;
  const holds = new Map();
  globalThis.__bodiPet = {
    alive,
    // The agent hides Bodi while it clicks or captures this page, so Bodi is never in the way.
    hold(id, mode) {
      if (mode === "keyboard") root.activeElement?.blur();
      clearTimeout(holds.get(id)?.timer);
      holds.delete(id);
      if (mode) holds.set(id, { mode, timer: setTimeout(() => globalThis.__bodiPet.hold(id), mode === "capture" ? 45_000 : 15_000) });
      pet.classList.toggle("passive", holds.size > 0);
      pet.style.visibility = [...holds.values()].some(hold => hold.mode === "capture") ? "hidden" : "";
    },
  };

  async function request(message) {
    try { if (alive()) return await chrome.runtime.sendMessage(message); }
    catch { /* A tab can outlive an extension reload. */ }
    return { ok: false, message: "Reload this tab to reconnect to Bodi." };
  }

  function applyState(next) {
    state = { ...state, ...next };
    if (!state.enabled && !panel.hidden) setOpen(false);
    render();
  }
  async function sync() {
    if (!alive()) { host.remove(); return; }
    if (loading || document.visibilityState !== "visible") return;
    loading = true;
    const version = revision;
    try {
      const result = await request({ type: "pet:state" });
      if (result?.ok && version === revision) applyState(result.data);
    } finally { loading = false; }
  }
  chrome.runtime.onMessage.addListener((msg, sender) => {
    if (sender.id !== chrome.runtime.id || msg?.type !== "pet:visibility-changed") return;
    revision++;
    if (!msg.enabled) applyState({ enabled: false, messages: [] });
    else void sync();
  });

  const minutes = (m) => m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`.replace(/ 0 min$/, "");
  function renderClock() {
    const session = state.session;
    const deadline = Date.parse(session?.endsAt);
    const running = (session?.status === "active" || session?.status === "break") && Number.isFinite(deadline);
    widget.dataset.running = String(running);
    live.hidden = !running;
    if (!running) return;
    const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    liveTask.textContent = `${session.status === "break" ? "On a break" : "Focusing"} · ${session.task || "Focus session"}`;
    liveTime.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }
  function renderCard() {
    card.hidden = !hovering || !panel.hidden;
    if (card.hidden) return;
    const s = state.stats;
    today.textContent = s ? minutes(s.todayMinutes) : state.paired ? "…" : "–";
    blocks.textContent = s ? String(s.todayBlocks) : state.paired ? "…" : "–";
    streak.textContent = s ? `${s.streakDays} d` : state.paired ? "…" : "–";
    focus.textContent = s?.focusPercent != null ? `${s.focusPercent}%` : s ? "–" : state.paired ? "…" : "–";
  }

  function messageRow(message) {
    const row = element("div", { className: message.from === "them" ? "message me" : "message" });
    const parts = message.from === "bodi" ? message.text.split(/(https?:\/\/[^\s<>]+)/g) : [message.text];
    for (const part of parts) {
      if (!/^https?:\/\//.test(part)) { row.append(part); continue; }
      const match = part.match(/^(.+?)([.,;!?)\]]*)$/);
      const url = match?.[1] || part;
      try {
        const parsed = new URL(url);
        if (parsed.username || parsed.password) { row.append(part); continue; }
        row.append(element("a", { href: parsed.href, target: "_blank", rel: "noreferrer noopener", textContent: url }), match?.[2] ?? "");
      } catch { row.append(part); }
    }
    return row;
  }

  function render() {
    pet.hidden = !state.enabled;
    renderClock();
    renderCard();
    const busy = state.busy || submitting;
    widget.dataset.busy = String(busy);
    const running = widget.dataset.running === "true";
    const pose = busy || running ? "focus" : "watch";
    if (portrait.getAttribute("src") !== art(pose)) portrait.src = art(pose);
    if (panel.hidden) return;
    const session = state.session;
    status.textContent = !state.paired ? "Chrome is unpaired"
      : session?.status === "active" ? `Focusing on ${session.task}`
      : session?.status === "break" ? "On a break" : "Ready to lock in";
    status.title = status.textContent;
    connect.hidden = !!state.paired;
    form.hidden = !state.paired;
    send.disabled = busy || !input.value.trim();
    const snapshot = JSON.stringify([state.messages, state.paired, busy, error]);
    if (snapshot === lastRender) return;
    lastRender = snapshot;
    transcript.replaceChildren(...state.messages.map(messageRow));
    if (!state.messages.length) {
      transcript.append(messageRow({ from: "bodi", text: state.paired
        ? "What are we working on? Ask me to start a timer, open something or help with this page."
        : "Connect this browser to Bodi to chat and see your timer." }));
    }
    if (busy) transcript.append(element("div", { className: "notice", textContent: "Bodi is working…" }));
    if (error) transcript.append(element("div", { className: "notice", textContent: error }));
    transcript.scrollTop = transcript.scrollHeight;
  }

  function setOpen(open) {
    if (open) pageFocus = document.activeElement;
    panel.hidden = !open;
    widget.setAttribute("aria-expanded", String(open));
    if (open) {
      render();
      (state.paired ? input : connect).focus();
      void sync();
    } else {
      render();
      widget.focus();
    }
  }

  async function sendMessage(event) {
    if (!event.isTrusted || submitting || state.busy || !state.paired) return;
    const text = input.value.trim();
    if (!text) return;
    error = "";
    submitting = true;
    input.value = "";
    // Give page actions back the focus the user had before opening chat.
    input.blur();
    if (pageFocus instanceof HTMLElement && pageFocus !== host && pageFocus.isConnected) pageFocus.focus({ preventScroll: true });
    render();
    const result = await request({ type: "pet:ask", text });
    if (!result?.ok) {
      error = result?.message || "Couldn’t send. Try again.";
      if (!input.value) input.value = text;
    }
    submitting = false;
    await sync();
    render();
  }

  // Drag Bodi anywhere on screen. The spot is kept as a share of the window, so it carries
  // across tabs, sites and window sizes. Bodi's card and chat open towards the middle of the screen.
  let place = null, drag = null, dragged = false;
  function applyPlace() {
    for (const side of ["left", "right", "top", "bottom"]) pet.style[side] = "";
    pet.classList.remove("left", "top");
    if (!place) return;
    const size = widget.offsetWidth || 84, margin = 6, vw = innerWidth, vh = innerHeight;
    const cx = Math.min(Math.max(place.fx * vw, size / 2 + margin), vw - size / 2 - margin);
    const cy = Math.min(Math.max(place.fy * vh, size / 2 + margin), vh - size / 2 - margin);
    const left = cx < vw / 2, top = cy < vh / 2;
    pet.classList.toggle("left", left);
    pet.classList.toggle("top", top);
    pet.style.left = left ? `${cx - size / 2}px` : "auto";
    pet.style.right = left ? "auto" : `${vw - cx - size / 2}px`;
    pet.style.top = top ? `${cy - size / 2}px` : "auto";
    pet.style.bottom = top ? "auto" : `${vh - cy - size / 2}px`;
  }
  const validPlace = (p) => p && Number.isFinite(p.fx) && Number.isFinite(p.fy) ? { fx: p.fx, fy: p.fy } : null;
  chrome.storage.local.get("petPlace").then(r => { place = validPlace(r.petPlace); applyPlace(); }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.petPlace && !drag?.moved) { place = validPlace(changes.petPlace.newValue); applyPlace(); }
  });
  addEventListener("resize", applyPlace);
  widget.addEventListener("pointerdown", e => {
    if (!e.isTrusted || e.button !== 0) return;
    const r = widget.getBoundingClientRect();
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: e.clientX - (r.left + r.width / 2), dy: e.clientY - (r.top + r.height / 2), moved: false };
    // Keep getting moves when a quick drag leaves the mascot before passing the threshold.
    widget.setPointerCapture(e.pointerId);
  });
  widget.addEventListener("pointermove", e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 5) return;
      drag.moved = true;
      pet.classList.add("dragging");
      hovering = false;
      renderCard();
    }
    place = { fx: (e.clientX - drag.dx) / innerWidth, fy: (e.clientY - drag.dy) / innerHeight };
    applyPlace();
  });
  const endDrag = e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.moved) {
      dragged = true;
      pet.classList.remove("dragging");
      if (alive()) chrome.storage.local.set({ petPlace: place }).catch(() => {});
    }
    drag = null;
  };
  widget.addEventListener("pointerup", endDrag);
  widget.addEventListener("pointercancel", endDrag);

  const hover = (on) => { if (drag?.moved) return; hovering = on; renderCard(); if (on) void sync(); };
  widget.addEventListener("pointerenter", () => hover(true));
  widget.addEventListener("pointerleave", () => hover(false));
  widget.addEventListener("focus", () => hover(true));
  widget.addEventListener("blur", () => hover(false));
  widget.addEventListener("click", e => {
    if (dragged) { dragged = false; return; }
    if (e.isTrusted) { hovering = false; setOpen(panel.hidden); }
  });
  close.addEventListener("click", e => { if (e.isTrusted) setOpen(false); });
  hide.addEventListener("click", async e => {
    if (!e.isTrusted) return;
    const result = await request({ type: "pet:visibility", enabled: false });
    if (!result?.ok) { error = result?.message || "Couldn’t hide Bodi."; render(); }
  });
  send.addEventListener("click", sendMessage);
  input.addEventListener("input", render);
  input.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); void sendMessage(e); }
  });
  connect.addEventListener("click", e => { if (e.isTrusted) void request({ type: "pet:connect" }); });
  root.addEventListener("keydown", e => {
    if (e.isTrusted && e.key === "Escape" && !panel.hidden) { e.preventDefault(); setOpen(false); }
    e.stopPropagation();
  });
  for (const event of ["click", "keyup", "input", "pointerdown", "pointerup"]) root.addEventListener(event, e => e.stopPropagation());
  document.addEventListener("visibilitychange", sync);
  addEventListener("pageshow", sync);
  const refresh = setInterval(() => {
    if (!alive()) {
      clearInterval(refresh);
      clearInterval(clock);
      host.remove();
      return;
    }
    void sync();
  }, 5000);
  const clock = setInterval(() => { if (!pet.hidden && document.visibilityState === "visible") renderClock(); }, 1000);
  void sync();
})();
