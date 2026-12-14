// Real input through Chrome's debugger protocol, for the places where page scripts ignore synthetic
// events: rich editors (Google Docs, Notion), keyboard shortcuts (YouTube "k"), wheel-driven feeds
// and apps that check event.isTrusted. It also keeps background tabs drawing and takes screenshots
// of them without bringing them forward. Bodi attaches only for the action and lets go a few seconds
// later, so Chrome's "Bodi started debugging this browser" bar shows only while it is working.
// Everything here fails soft: callers fall back to DOM events when the debugger is unavailable
// (DevTools already open on the tab, chrome:// pages, or the permission missing).

const attached = new Map(); // tabId → detach timer
const attaching = new Map(); // tabId → pending attach, so parallel calls share one attach
const IDLE_MS = 6000;

if (chrome.debugger?.onDetach) {
  chrome.debugger.onDetach.addListener((source) => {
    const t = attached.get(source.tabId);
    if (t) clearTimeout(t);
    attached.delete(source.tabId);
  });
}

async function attach(tabId) {
  if (!chrome.debugger) throw new Error("debugger unavailable");
  if (attaching.has(tabId)) await attaching.get(tabId);
  if (attached.has(tabId)) clearTimeout(attached.get(tabId));
  else {
    const pending = (async () => {
      await chrome.debugger.attach({ tabId }, "1.3");
      // Background tabs are hidden: Chrome stops drawing them, so feeds stop loading and frame-based
      // page code stalls. Focus emulation makes the tab render as if it were in front, without
      // bringing it forward. It ends when Bodi detaches.
      await chrome.debugger.sendCommand({ tabId }, "Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
    })();
    attaching.set(tabId, pending);
    try { await pending; } finally { attaching.delete(tabId); }
  }
  attached.set(tabId, setTimeout(() => detach(tabId), IDLE_MS));
}

/** Keep a tab rendering (and Bodi attached) for the next few seconds, even in the background. */
export async function wake(tabId) {
  await attach(tabId);
}

export async function detach(tabId) {
  const t = attached.get(tabId);
  if (t) clearTimeout(t);
  attached.delete(tabId);
  try { await chrome.debugger.detach({ tabId }); } catch { /* already gone */ }
}

async function send(tabId, method, params = {}) {
  await attach(tabId);
  return chrome.debugger.sendCommand({ tabId }, method, params);
}

/** Insert text at the focused caret, exactly like a person typing or pasting. */
export async function insertText(tabId, text) {
  // Long text in one go; newlines need real Enter presses in most editors.
  const parts = String(text).split("\n");
  for (const [i, part] of parts.entries()) {
    if (part) await send(tabId, "Input.insertText", { text: part });
    if (i < parts.length - 1) await pressKey(tabId, "Enter", { shift: false });
  }
}

const KEYS = {
  Enter: [13, "Enter", "\r"], Tab: [9, "Tab"], Escape: [27, "Escape"], Backspace: [8, "Backspace"], Delete: [46, "Delete"],
  ArrowUp: [38, "ArrowUp"], ArrowDown: [40, "ArrowDown"], ArrowLeft: [37, "ArrowLeft"], ArrowRight: [39, "ArrowRight"],
  PageUp: [33, "PageUp"], PageDown: [34, "PageDown"], Home: [36, "Home"], End: [35, "End"], " ": [32, "Space", " "], Space: [32, "Space", " "],
  F5: [116, "F5"], F11: [122, "F11"],
};
const MOD = { alt: 1, ctrl: 2, meta: 4, shift: 8 };

/** Parse "Ctrl+Shift+K", "Enter", "k", "PageDown". Returns null for anything unsupported. */
export function parseKey(spec) {
  const parts = String(spec || "").split("+").map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return null;
  let key = parts.pop();
  const mods = { alt: false, ctrl: false, meta: false, shift: false };
  for (const p of parts) {
    const m = p.toLowerCase().replace(/^control$/, "ctrl").replace(/^(cmd|command|win|super)$/, "meta").replace(/^option$/, "alt");
    if (!(m in mods)) return null;
    mods[m] = true;
  }
  if (/^space$/i.test(key)) key = " ";
  const named = Object.keys(KEYS).find((k) => k.toLowerCase() === key.toLowerCase());
  if (named) key = named;
  else if (!/^[\x21-\x7e]$/.test(key)) return null;
  return { key, mods };
}

export async function pressKey(tabId, spec, extraMods = {}) {
  const parsed = typeof spec === "string" ? parseKey(spec) : spec;
  if (!parsed) throw new Error("unsupported key");
  const mods = { ...parsed.mods, ...extraMods };
  const modifiers = Object.entries(mods).reduce((m, [k, on]) => m | (on ? MOD[k] : 0), 0);
  let vk, code, text;
  if (KEYS[parsed.key]) [vk, code, text] = KEYS[parsed.key];
  else {
    const ch = parsed.key;
    const up = ch.toUpperCase();
    vk = /[A-Z]/.test(up) ? up.charCodeAt(0) : /[0-9]/.test(ch) ? ch.charCodeAt(0) : 0;
    code = /[A-Z]/.test(up) ? `Key${up}` : /[0-9]/.test(ch) ? `Digit${ch}` : "";
    text = modifiers & (MOD.ctrl | MOD.meta | MOD.alt) ? undefined : (mods.shift ? up : ch);
  }
  const key = parsed.key === " " ? " " : parsed.key;
  const base = { modifiers, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  await send(tabId, "Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...base, ...(text && { text, unmodifiedText: text }) });
  await send(tabId, "Input.dispatchKeyEvent", { type: "keyUp", ...base });
}

/** A real mouse click at viewport CSS coordinates. */
export async function clickAt(tabId, x, y, clickCount = 1) {
  for (let n = 1; n <= clickCount; n++) {
    await send(tabId, "Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await send(tabId, "Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: n });
    await send(tabId, "Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: n });
  }
}

/** A real mouse-wheel scroll at viewport CSS coordinates (pages like Shorts ignore script scrolling). */
export async function wheel(tabId, x, y, deltaY) {
  await send(tabId, "Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await send(tabId, "Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY });
}

const SHOT_MAX_WIDTH = 1280;
const SHOT_QUALITY = 60;

/**
 * Capture what the tab shows right now, as a JPEG. Works on background tabs: they are drawn
 * through focus emulation, never brought to the front.
 * @returns {Promise<{ data: string, mime: string, width: number, height: number }>} base64 data
 */
export async function screenshot(tabId) {
  const m = await send(tabId, "Page.getLayoutMetrics");
  const vv = m.cssVisualViewport || m.visualViewport || {};
  const width = Math.max(1, Math.round(vv.clientWidth || 1280));
  const height = Math.max(1, Math.round(vv.clientHeight || 800));
  const scale = Math.min(1, SHOT_MAX_WIDTH / width);
  const r = await send(tabId, "Page.captureScreenshot", {
    format: "jpeg", quality: SHOT_QUALITY,
    clip: { x: vv.pageX || 0, y: vv.pageY || 0, width, height, scale },
  });
  return { data: r.data, mime: "image/jpeg", width: Math.round(width * scale), height: Math.round(height * scale) };
}
