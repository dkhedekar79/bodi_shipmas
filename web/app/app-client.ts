"use client";
// Signed-in app helpers: who you are, your live session, the extension bridge and session controls.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api, ApiError, event, type Conns, type PubEvent, type PubSession } from "./lib-client";

export interface Me { id: string; name: string; firstName: string; onboarded: boolean; memberSince: string; personality?: string; }
export interface Live { session: PubSession; events: PubEvent[]; connections: Conns; }
export interface FocusBlock {
  id: string; task: string; plannedMinutes: number; startedAt: string; endedAt: string | null;
  focusMinutes: number; breaks: number; outcome: "completed" | "stopped" | "in_progress";
  distractions: { tabs: number; phone: number; drift: number; total: number }; sites: string[];
  activity: Activity | null; focusPercent: number | null;
}
/** Seconds measured by the extension during focus time. */
export interface Activity { working: number; distracted: number; idle: number; away: number }
export interface ActivitySummary { activity: Activity; focusPercent: number | null; workingMinutes: number }
export interface Stats {
  weekMinutes: number; weekBlocks: number; totalMinutes: number; totalBlocks: number; streakDays: number;
  focusScore: number | null; completedRate: number | null;
  days: { date: string; label: string; minutes: number; blocks: number }[]; topTasks: { task: string; minutes: number }[];
  today: ActivitySummary; week: ActivitySummary;
}

// One copy of "who you are + your live session" for the whole tab, shared by every app page. Switching
// pages shows the last copy straight away and refreshes it, instead of a spinner until two requests return.
interface Shared { me: Me | null; live: Live | null; queuedAt?: number; }
const EMPTY: Shared = { me: null, live: null };
let shared: Shared = EMPTY;
let stopRevision = 0;
const sharedSubs = new Set<() => void>();
function setShared(next: Shared) { shared = next; sharedSubs.forEach((f) => f()); }
function watchShared(cb: () => void) { sharedSubs.add(cb); return () => { sharedSubs.delete(cb); }; }

// The extension accepts a launch command before its timer actually starts.
// Keep that state across client-side navigation from Home to Focus.
export function markLaunchQueued() {
  if (shared.live?.session.status === "active" || shared.live?.session.status === "break") return;
  setShared({ ...shared, queuedAt: Date.now() });
}
export function useLaunchTime() {
  return useSyncExternalStore(watchShared, () => shared.queuedAt, () => undefined);
}

/** No workspace in this browser (or it was deleted): start one in onboarding. */
export function noWorkspace() {
  setShared(EMPTY);
  document.cookie = "bodi_signed_in=; Path=/; Max-Age=0";
  location.replace("/onboarding");
}

/**
 * This browser's workspace plus its live session, polled while the page is visible.
 * With allowMissing (onboarding), a browser without a workspace gets missing=true instead of a redirect.
 */
export function useLive(pollMs = 2500, { allowMissing = false } = {}) {
  // The server snapshot is empty, so a full page load hydrates to the skeleton and then fills in.
  const { me, live } = useSyncExternalStore(watchShared, () => shared, () => EMPTY);
  const [offline, setOffline] = useState(false);
  const [missing, setMissing] = useState(false);
  const load = useCallback(async () => {
    try {
      const revision = stopRevision;
      const r = await api<{ user: Me } & Live>("/api/me");
      if (revision !== stopRevision) return;
      wakeChromeForDesktop(r.events);
      const running = r.session.status === "active" || r.session.status === "break";
      const queuedAt = !running && shared.me?.id === r.user.id ? shared.queuedAt : undefined;
      setShared({ queuedAt, me: r.user, live: { session: r.session, events: r.events, connections: r.connections } });
      setOffline(false); setMissing(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        if (allowMissing) { setShared(EMPTY); return void setMissing(true); }
        return void noWorkspace();
      }
      setOffline(true);
    }
  }, [allowMissing]);
  useEffect(() => {
    // Initial fetch; state is set after the response arrives.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    if (!pollMs) return;
    const id = setInterval(() => { if (document.visibilityState === "visible") void load(); }, pollMs);
    return () => clearInterval(id);
  }, [load, pollMs]);
  return { me, live, offline, missing, reload: load };
}

// ---------- extension bridge (only works on Bodi's own site) ----------
export function extensionVersion(): string | null {
  return typeof document === "undefined" ? null : document.documentElement.dataset.bodiExtension ?? null;
}
/** Watch for the extension to appear (it marks <html data-bodi-extension> once its content script runs). */
function watchExtension(cb: () => void) {
  const obs = new MutationObserver(cb);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-bodi-extension"] });
  return () => obs.disconnect();
}
export function useExtensionInstalled() {
  return useSyncExternalStore(watchExtension, extensionVersion, () => null);
}
export function askExtension(type: "pair" | "open_vision" | "open_studio" | "poll" | "sync_session" | "get_settings" | "set_settings", extra: Record<string, unknown> = {}, timeoutMs = 15_000): Promise<{ ok: boolean; error?: string; data?: unknown }> {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    const done = (r: { ok: boolean; error?: string; data?: unknown }) => { removeEventListener("message", onMsg); clearTimeout(timer); resolve(r); };
    const onMsg = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== location.origin || e.data?.source !== "bodi-extension" || e.data.id !== id) return;
      done({ ok: !!e.data.ok, error: e.data.error, data: e.data.data });
    };
    const timer = setTimeout(() => done({ ok: false, error: "The extension didn't answer. Reload this page and try again." }), timeoutMs);
    addEventListener("message", onMsg);
    window.postMessage({ source: "bodi-site", type, id, ...extra }, location.origin);
  });
}

/** Ask the extension in this browser, if any, to read its command queue now rather than on its 30 s alarm. */
function nudgeExtension() {
  if (typeof window === "undefined" || !extensionVersion()) return;
  void askExtension("poll", {}, 3000);
}
let lastDesktopWake = "";
function wakeChromeForDesktop(events: PubEvent[]) {
  if (!extensionVersion()) return;
  const pending = events.find((event) => event.type === "command_queued" && event.data.source === "desktop"
    && Date.now() - Date.parse(event.receivedAt) < 60_000);
  if (!pending || pending.eventId === lastDesktopWake) return;
  lastDesktopWake = pending.eventId;
  if (events.some((event) => event.type === "command_acked" && event.data.id === pending.data.id)) return;
  nudgeExtension();
}
/** Queue a command for the paired Chrome and wake the extension if it runs in this browser. */
async function queue<T = unknown>(command: { type: string; payload: Record<string, unknown> }) {
  const r = await api<T>("/api/commands", { method: "POST", body: command });
  nudgeExtension();
  return r;
}

// ---------- session controls ----------
const chromeOnline = (c?: Conns | null) => !!(c?.extensionPaired && c.extensionConnected);
async function run(conns: Conns | null | undefined, command: { type: string; payload: Record<string, unknown> }, fallback: { type: string; data: Record<string, unknown> }) {
  if (chromeOnline(conns)) {
    try { await queue(command); return "chrome" as const; }
    catch (e) { if (!(e instanceof ApiError && e.status === 409)) throw e; }
  }
  await event("", fallback.type, fallback.data).catch(async (e) => {
    // A paired extension owns the timer: if it just came online, hand over to it.
    if (e instanceof ApiError && e.status === 409) { await queue(command); return; }
    throw e;
  });
  return "web" as const;
}
export const controls = {
  start: (conns: Conns | null | undefined, task: string, duration: number) =>
    run(conns, { type: "start_focus", payload: { task, duration } }, { type: "session_started", data: { task, duration } }),
  break: (conns: Conns | null | undefined, duration: number) =>
    run(conns, { type: "start_break", payload: { duration } }, { type: "break_started", data: { duration } }),
  stop: async (session: PubSession) => {
    await event("", "session_stopped", { startedAt: session.startedAt });
    const live = shared.live;
    if (live && live.session.id === session.id && live.session.startedAt === session.startedAt) {
      stopRevision++;
      setShared({ ...shared, live: { ...live, session: { ...session, status: "stopped", endsAt: new Date().toISOString() } } });
    }
    if (extensionVersion()) void askExtension("sync_session", {}, 3000);
  },
  ask: (text: string) => queue<{ id: string }>({ type: "agent_task", payload: { text } }),
};
export { chromeOnline };

// ---------- formatting ----------
export function minutesLabel(m: number) {
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60), r = Math.round(m % 60);
  return r ? `${h} h ${r} min` : `${h} h`;
}
export function clock(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}
export function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 5 ? "Up late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}
// One shared clock for every timer on the page.
let clockNow = 0;
const clockSubs = new Set<() => void>();
let clockTimer: ReturnType<typeof setInterval> | undefined;
function tick() { clockNow = Date.now(); clockSubs.forEach((f) => f()); }
function watchClock(cb: () => void) {
  clockSubs.add(cb);
  if (!clockTimer) { clockTimer = setInterval(tick, 1000); queueMicrotask(tick); }
  return () => { clockSubs.delete(cb); if (!clockSubs.size) { clearInterval(clockTimer); clockTimer = undefined; } };
}
/** Ticks every second; 0 on the server and before the first tick, so markup matches. */
export function useNow() {
  return useSyncExternalStore(watchClock, () => clockNow, () => 0);
}
export function useOnce(fn: () => void) {
  const done = useRef(false);
  useEffect(() => { if (!done.current) { done.current = true; fn(); } });
}
