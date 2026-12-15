"use client";
// Bodi, always on screen in the corner of every app page. Click it to chat; hover it for today's stats.
// "See what Bodi can do for you" on the start form opens the same chat with Bodi's set-up plan.
// It can be hidden from the chat and brought back in Settings.
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { askExtension, chromeOnline, clock, controls, extensionVersion, markLaunchQueued, minutesLabel, useLive, useNow, type FocusBlock, type Live, type Stats } from "./app-client";
import { api, ApiError } from "./lib-client";
import { agentText, type FocusPlan } from "@/lib/focus-plan";
import Chat from "./chat";

// ---------- shared pet state (one pet per tab, survives page changes) ----------
export interface PlanRequest { task: string; minutes: number; }
interface PetState { open: boolean; plan: PlanRequest | null; planId: number; }
let pet: PetState = { open: false, plan: null, planId: 0 };
const subs = new Set<() => void>();
const setPet = (next: Partial<PetState>) => { pet = { ...pet, ...next }; subs.forEach((f) => f()); };
const watchPet = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const usePet = () => useSyncExternalStore(watchPet, () => pet, () => pet);

/** Open the pet chat with Bodi's plan for this task. */
export function openBodiPlan(req: PlanRequest) {
  setPet({ open: true, plan: req, planId: pet.planId + 1 });
}

const HIDDEN_KEY = "bodi.pet.hidden";
const hiddenSubs = new Set<() => void>();
const readHidden = () => { try { return localStorage.getItem(HIDDEN_KEY) === "1"; } catch { return false; } };
const watchHidden = (f: () => void) => {
  hiddenSubs.add(f);
  const onStorage = (e: StorageEvent) => { if (e.key === HIDDEN_KEY) f(); };
  addEventListener("storage", onStorage);
  return () => { hiddenSubs.delete(f); removeEventListener("storage", onStorage); };
};
export function usePetHidden() { return useSyncExternalStore(watchHidden, readHidden, () => false); }
/** One switch for Bodi everywhere: this site and, through the extension, every other tab in Chrome. */
export function setPetHidden(hidden: boolean) {
  try { if (hidden) localStorage.setItem(HIDDEN_KEY, "1"); else localStorage.removeItem(HIDDEN_KEY); } catch { /* storage off */ }
  hiddenSubs.forEach((f) => f());
  if (extensionVersion()) void askExtension("set_settings", { settings: { petEnabled: !hidden } }, 4000);
}

// ---------- dragging: Bodi stays where the user drops him ----------
type Place = { fx: number; fy: number };
const PLACE_KEY = "bodi.pet.place";
function readPlace(): Place | null {
  try {
    const p = JSON.parse(localStorage.getItem(PLACE_KEY) || "null");
    return p && Number.isFinite(p.fx) && Number.isFinite(p.fy) ? { fx: p.fx, fy: p.fy } : null;
  } catch { return null; }
}
// Pins the pet's mascot centre to a share of the window, and opens the card and chat towards the middle.
function applyPlace(el: HTMLElement, body: HTMLElement, place: Place | null) {
  for (const side of ["left", "right", "top", "bottom"] as const) el.style[side] = "";
  delete el.dataset.left; delete el.dataset.top;
  el.dataset.docked = String(!place);
  if (!place) return;
  const size = body.offsetWidth || 92, margin = 8, vw = innerWidth, vh = innerHeight;
  const cx = Math.min(Math.max(place.fx * vw, size / 2 + margin), vw - size / 2 - margin);
  const cy = Math.min(Math.max(place.fy * vh, size / 2 + margin), vh - size / 2 - margin);
  const left = cx < vw / 2, top = cy < vh / 2;
  if (left) el.dataset.left = "true";
  if (top) el.dataset.top = "true";
  el.style.left = left ? `${cx - size / 2}px` : "auto";
  el.style.right = left ? "auto" : `${vw - cx - size / 2}px`;
  el.style.top = top ? `${cy - size / 2}px` : "auto";
  el.style.bottom = top ? "auto" : `${vh - cy - size / 2}px`;
}
function usePetDrag(onDragStart: () => void) {
  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLButtonElement>(null);
  const place = useRef<Place | null>(null);
  const drag = useRef<{ id: number; x0: number; y0: number; dx: number; dy: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    place.current = readPlace();
    const apply = () => { if (root.current && body.current) applyPlace(root.current, body.current, place.current); };
    apply();
    const onStorage = (e: StorageEvent) => { if (e.key === PLACE_KEY) { place.current = readPlace(); apply(); } };
    addEventListener("resize", apply);
    addEventListener("storage", onStorage);
    return () => { removeEventListener("resize", apply); removeEventListener("storage", onStorage); };
  });
  const handlers = {
    onPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
      if (e.button !== 0) return;
      const r = e.currentTarget.getBoundingClientRect();
      drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: e.clientX - (r.left + r.width / 2), dy: e.clientY - (r.top + r.height / 2), moved: false };
      // Keep getting moves when a quick drag leaves the mascot before passing the threshold.
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 5) return;
        d.moved = true;
        setDragging(true);
        onDragStart();
      }
      place.current = { fx: (e.clientX - d.dx) / innerWidth, fy: (e.clientY - d.dy) / innerHeight };
      if (root.current && body.current) applyPlace(root.current, body.current, place.current);
    },
    onPointerUp(e: React.PointerEvent<HTMLButtonElement>) {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      if (d.moved) {
        dragged.current = true;
        setDragging(false);
        try { localStorage.setItem(PLACE_KEY, JSON.stringify(place.current)); } catch {}
      }
      drag.current = null;
    },
  };
  // A drag ends with a click on the mascot; swallow it so dropping Bodi doesn't open the chat.
  const tookClick = () => { const was = dragged.current; dragged.current = false; return was; };
  return { root, body, dragging, handlers: { ...handlers, onPointerCancel: handlers.onPointerUp }, tookClick };
}

// ---------- the pet ----------
export default function BodiPet() {
  const { live } = useLive(0);
  const state = usePet();
  const hidden = usePetHidden();
  const [hover, setHover] = useState(false);
  const [note, setNote] = useState(false);
  const pane = useRef<HTMLDivElement>(null);
  const { root: petRef, body: bodyRef, dragging, handlers: dragHandlers, tookClick } = usePetDrag(() => setHover(false));
  useEffect(() => {
    if (!state.open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setPet({ open: false }); };
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [state.open]);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(false), 5000);
    return () => clearTimeout(t);
  }, [note]);
  if (!live) return null;
  // A plan the user asked for still shows while Bodi is hidden.
  if (hidden && !(state.open && state.plan)) {
    return note ? <p className="pet-note" role="status">Bodi is hidden. Bring it back in <Link className="link" href="/account#bodi">Settings</Link>.</p> : null;
  }
  const running = live.session.status === "active" || live.session.status === "break";
  return (
    <div className="pet" data-open={state.open} data-dragging={dragging} ref={petRef}>
      {state.open && <div className="pet-pane" ref={pane} role="dialog" aria-label="Bodi">
        <div className="pet-pane-tools">
          <button type="button" className="link" onClick={() => { setPet({ open: false, plan: null }); setPetHidden(true); setNote(true); }}>Hide Bodi</button>
          <button type="button" className="pet-x" aria-label="Close chat" onClick={() => setPet({ open: false })}>×</button>
        </div>
        {state.plan ? <PlanChat key={state.planId} req={state.plan} live={live} /> : <Chat key={live.session.id} live={live} />}
      </div>}
      {hover && !state.open && <PetStats live={live} />}
      <button type="button" className="pet-body" ref={bodyRef} data-running={running} aria-expanded={state.open} aria-label={state.open ? "Close Bodi chat" : "Chat with Bodi"}
        title="Click to chat · drag to move" {...dragHandlers}
        onMouseEnter={() => { if (!dragging) setHover(true); }} onMouseLeave={() => setHover(false)} onFocus={() => setHover(true)} onBlur={() => setHover(false)}
        onClick={() => { if (tookClick()) return; setHover(false); setPet({ open: !state.open, plan: state.open ? state.plan : null }); }}>
        <Image draggable={false} src={running ? "/bodi/mood/mood-focus-256.webp" : "/bodi/mood/mood-watch-256.webp"} width={84} height={84} alt="" priority />
      </button>
    </div>
  );
}

// ---------- hover card: today at a glance ----------
let statsCache: { at: number; stats: Stats; blocks: FocusBlock[] } | null = null;
function PetStats({ live }: { live: Live }) {
  const [data, setData] = useState(statsCache);
  const now = useNow();
  useEffect(() => {
    if (statsCache && Date.now() - statsCache.at < 60_000) return;
    let off = false;
    api<{ stats: Stats; blocks: FocusBlock[] }>(`/api/history?tz=${new Date().getTimezoneOffset()}`)
      .then((r) => { statsCache = { at: Date.now(), ...r }; if (!off) setData(statsCache); }).catch(() => {});
    return () => { off = true; };
  }, []);
  const { session } = live;
  const running = session.status === "active" || session.status === "break";
  const today = data?.stats.days.at(-1);
  return (
    <div className="pet-stats" role="status">
      {running && <p className="pet-live"><span>{session.status === "break" ? "On a break" : "Focusing"} · {session.task}</span>
        <strong>{now ? clock(Date.parse(session.endsAt) - now) : "--:--"}</strong></p>}
      <dl>
        <div><dt>Today</dt><dd>{today ? minutesLabel(today.minutes) : "…"}</dd></div>
        <div><dt>Sessions</dt><dd>{today ? today.blocks : "…"}</dd></div>
        <div><dt>Streak</dt><dd>{data ? `${data.stats.streakDays} d` : "…"}</dd></div>
        <div><dt>Focused</dt><dd>{data ? (data.stats.today?.focusPercent != null ? `${data.stats.today.focusPercent}%` : "–") : "…"}</dd></div>
      </dl>
      <small>Click to chat with Bodi</small>
    </div>
  );
}

// ---------- the plan, inside the chat ----------
type Turn = { from: "me"; text: string } | { from: "bodi"; plan: FocusPlan } | { from: "sys"; text: string };

function PlanChat({ req, live }: { req: PlanRequest; live: Live }) {
  const router = useRouter();
  const { reload } = useLive(0);
  const [turns, setTurns] = useState<Turn[]>([{ from: "me", text: `Help me with “${req.task}” · ${req.minutes} min` }]);
  const [loading, setLoading] = useState(true);
  const [adjusting, setAdjusting] = useState(false);
  const [text, setText] = useState("");
  const [launching, setLaunching] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const online = chromeOnline(live.connections);
  const latest = [...turns].reverse().find((t): t is Extract<Turn, { from: "bodi" }> => t.from === "bodi")?.plan;

  const ask = async (request?: string, previous?: FocusPlan) => {
    setLoading(true);
    try {
      const r = await api<{ plan: FocusPlan }>("/api/focus-plan", { method: "POST", body: { task: req.task, minutes: previous?.minutes ?? req.minutes, request, previous } });
      setTurns((t) => [...t, { from: "bodi", plan: r.plan }]);
    } catch (e) {
      setTurns((t) => [...t, { from: "sys", text: e instanceof ApiError && e.status === 429 ? "That’s a lot of plans. Give it a minute." : "I couldn’t make a plan just now. Try again." }]);
    } finally { setLoading(false); }
  };
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void ask();
  });
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [turns.length, loading, adjusting]);

  const adjust = (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.replace(/\s+/g, " ").trim();
    if (!t || loading || !latest) return;
    setTurns((x) => [...x, { from: "me", text: t }]);
    setText(""); setAdjusting(false);
    void ask(t, latest);
  };
  const go = async () => {
    if (!latest || launching) return;
    setLaunching(true);
    try {
      const where = await controls.start(live.connections, req.task, latest.minutes);
      if (where === "chrome") {
        markLaunchQueued();
        await controls.ask(agentText(latest)).catch(() => {
          setTurns((t) => [...t, { from: "sys", text: "Your timer started, but I couldn’t reach Chrome to set things up." }]);
        });
      }
      await reload();
      setPet({ open: false, plan: null });
      router.push("/lockin");
    } catch {
      setTurns((t) => [...t, { from: "sys", text: "Couldn’t start. Check your connection and try again." }]);
      setLaunching(false);
    }
  };

  return (
    <section className="panel chat" aria-label="Bodi’s plan">
      <div className="chat-head">
        <Image src="/bodi/mood/mood-encourage-256.webp" width={38} height={38} alt="" />
        <div><strong>Bodi</strong><span>{online ? "Here’s what I can do for you" : "Connect Chrome so I can set things up"}</span></div>
      </div>
      <div className="chat-log" ref={log} aria-live="polite">
        {turns.map((t, i) => t.from === "bodi" ? (
          <div key={i} className="msg bodi plan-msg">
            <p>{t.plan.intro}</p>
            <ol>{t.plan.steps.map((s, j) => <li key={j}>{s.say}</li>)}</ol>
            <p>{t.plan.closing}</p>
          </div>
        ) : <p key={i} className={`msg ${t.from}`}>{t.text}</p>)}
        {loading && <span className="typing" aria-label="Bodi is planning"><i /><i /><i /></span>}
        {!online && !loading && latest && <p className="msg sys">Chrome isn’t connected, so “Let’s go” only starts the timer. <Link className="link" href="/onboarding?step=chrome">Connect Chrome</Link></p>}
      </div>
      {latest && !loading && !adjusting && <div className="chat-suggest plan-actions">
        <button type="button" className="go" disabled={launching} onClick={() => void go()}>{launching ? "Starting…" : "OK, let’s go!"}</button>
        <button type="button" disabled={launching} onClick={() => setAdjusting(true)}>Adjust the plan</button>
      </div>}
      {adjusting && <form className="chat-form" onSubmit={adjust}>
        <label className="sr-only" htmlFor="plan-adjust">How should Bodi set it up instead?</label>
        <input id="plan-adjust" autoFocus value={text} onChange={(e) => setText(e.target.value)} maxLength={400} autoComplete="off"
          placeholder="e.g. Keep my tabs, open Notion, 50 min" />
        <button aria-label="Update the plan" disabled={!text.trim()}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </button>
      </form>}
    </section>
  );
}
