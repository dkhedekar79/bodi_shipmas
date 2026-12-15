// The pet accepts direct interaction in Chrome's isolated world. It has no window.postMessage bridge.
(() => {
  if (globalThis.__bodiPet?.alive()) return;
  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  if (!alive()) return;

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
  const pill = element("span", { className: "pill", textContent: "Bodi" });
  const widget = element("button", { type: "button", className: "widget" }, portrait, pill);
  widget.setAttribute("aria-label", "Chat with Bodi");
  widget.setAttribute("aria-expanded", "false");
  widget.setAttribute("aria-controls", "pet-chat");

  const status = element("span", { className: "status" });
  const close = element("button", { className: "header-btn", type: "button", textContent: "✕", title: "Close chat" });
  close.setAttribute("aria-label", "Close Bodi chat");
  const hide = element("button", { className: "header-btn", type: "button", textContent: "Hide", title: "Hide the pet. Show it again from the Bodi extension menu." });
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

  const pet = element("div", { className: "pet", hidden: true }, panel, widget);
  root.append(pet);
  // An extension update can leave a detached runtime's widget in an already-open tab.
  document.querySelector("bodi-floating-pet")?.remove();
  document.documentElement.append(host);

  let state = { enabled: false, paired: false, messages: [], session: null, busy: false };
  let pageFocus, lastRender = "", error = "", submitting = false, loading = false;
  let revision = 0;
  const holds = new Map();
  globalThis.__bodiPet = {
    alive,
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
    state = next;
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

  function renderClock() {
    const session = state.session;
    const deadline = Date.parse(session?.endsAt);
    const running = (session?.status === "active" || session?.status === "break") && Number.isFinite(deadline);
    const seconds = running ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : 0;
    const label = running ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : "Bodi";
    if (pill.textContent !== label) pill.textContent = label;
    widget.dataset.running = String(running);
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
    const busy = state.busy || submitting;
    widget.dataset.busy = String(busy);
    const pose = busy ? "focus" : "watch";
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
        ? "What are we working on? Ask me to start a timer or help with this page."
        : "Pair this browser to chat and see the same timer as your dashboard." }));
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

  widget.addEventListener("click", e => { if (e.isTrusted) setOpen(panel.hidden); });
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
  }, 4000);
  const clock = setInterval(() => { if (!pet.hidden && document.visibilityState === "visible") renderClock(); }, 1000);
  void sync();
})();
