"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppShell, DeviceChips, PageSkeleton } from "../app-shell";
import { chromeOnline, clock, controls, minutesLabel, useLive, useNow, type Live } from "../app-client";
import { ApiError, type PubEvent } from "../lib-client";
import StartForm from "../start-form";
import MessageText from "./message-text";

export default function LockIn() {
  const { me, live, offline, reload } = useLive(2000);
  if (!me || !live) return <AppShell me={me} active="lockin"><PageSkeleton kind="lockin" label="Getting your session" /></AppShell>;
  const status = live.session.status;
  const running = status === "active" || status === "break";
  return (
    <AppShell me={me} active="lockin">
      {offline && <p className="offline-note" role="status">Can’t reach Bodi right now. Retrying…</p>}
      <div className="lock">
        <div className="lock-main">
          {running ? <Timer live={live} reload={reload} /> : <StartPanel live={live} reload={reload} />}
          {running && <SessionPanel live={live} />}
        </div>
        <div className="lock-side">
          <Chat key={live.session.id} live={live} />
        </div>
      </div>
    </AppShell>
  );
}

function lastOf(events: PubEvent[], type: string) {
  for (let i = events.length - 1; i >= 0; i--) if (events[i].type === type) return events[i];
  return null;
}

function Timer({ live, reload }: { live: Live; reload: () => Promise<void> }) {
  const now = useNow();
  const { session, events, connections } = live;
  const onBreak = session.status === "break";
  const breakEv = onBreak ? lastOf(events, "break_started") : null;
  const total = onBreak ? (Number(breakEv?.data.duration) || 5) * 60_000 : session.duration * 60_000;
  const left = now ? Math.max(0, Date.parse(session.endsAt) - now) : total;
  const C = 2 * Math.PI * 140;
  const pct = Math.min(1, Math.max(0, left / total));
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (!confirmEnd) return; const t = setTimeout(() => setConfirmEnd(false), 4000); return () => clearTimeout(t); }, [confirmEnd]);
  // Show the time left in the tab title so it's visible from other tabs.
  useEffect(() => {
    if (!now) return;
    document.title = `${clock(left)} · ${onBreak ? "Break" : session.task} · Bodi`;
    return () => { document.title = "Lock in · Bodi"; };
  }, [now, left, onBreak, session.task]);
  const act = async (name: string, fn: () => Promise<unknown>) => {
    setBusy(name); setErr(null);
    try { await fn(); await reload(); } catch (e) { setErr(e instanceof ApiError ? "That didn’t go through. Try again." : "You look offline. Try again."); }
    finally { setBusy(null); setConfirmEnd(false); }
  };
  const endsLabel = new Date(session.endsAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return (
    <section className="timer-card" aria-label="Focus timer">
      <span className="status-pill" data-status={session.status}>{onBreak ? "☕ On a break" : "● Locked in"}</span>
      <h1>{session.task}</h1>
      <div className="timer-ring" data-status={session.status}>
        <svg viewBox="0 0 300 300" aria-hidden="true">
          <circle className="track" cx="150" cy="150" r="140" fill="none" strokeWidth="10" />
          <circle className="prog" cx="150" cy="150" r="140" fill="none" strokeWidth="10" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - pct)} />
        </svg>
        <div className="ring-center" role="timer" aria-live="off">
          <strong>{clock(left)}</strong>
          <span>{left === 0 && now ? "Wrapping up…" : onBreak ? `Back to it at ${endsLabel}` : `Ends at ${endsLabel}`}</span>
        </div>
      </div>
      <div className="timer-actions">
        {onBreak ? (
          <button className="primary" disabled={!!busy} onClick={() => act("resume", () => controls.start(connections, session.task, Math.max(5, session.duration)))}>{busy === "resume" ? "Starting…" : "End break, lock back in"}</button>
        ) : (
          <>
            <button disabled={!!busy} onClick={() => act("b5", () => controls.break(connections, 5))}>{busy === "b5" ? "…" : "5 min break"}</button>
            <button disabled={!!busy} onClick={() => act("b10", () => controls.break(connections, 10))}>{busy === "b10" ? "…" : "10 min break"}</button>
          </>
        )}
        <button disabled={!!busy} aria-live="polite" onClick={() => confirmEnd ? act("stop", () => controls.stop(connections)) : setConfirmEnd(true)}>
          {busy === "stop" ? "Ending…" : confirmEnd ? "Tap again to end" : "End session"}
        </button>
      </div>
      {err && <p className="note" role="alert">{err}</p>}
      <p className="note">{chromeOnline(connections) ? "Chrome is keeping you on task." : "Tip: connect Chrome so Bodi can nudge you off distracting sites."}</p>
    </section>
  );
}

function StartPanel({ live, reload }: { live: Live; reload: () => Promise<void> }) {
  const { session, connections } = live;
  const now = useNow();
  const justDone = session.status === "completed" && !!now && now - Date.parse(session.endsAt) < 30 * 60_000 && session.task !== "Getting started";
  const [busy, setBusy] = useState(false);
  return (
    <section className="panel lock-start">
      {justDone ? (
        <>
          <Image src="/bodi/mood/mood-celebrate-256.webp" width={120} height={120} alt="" />
          <h1>Nice work. That’s {minutesLabel(session.duration)} done.</h1>
          <p className="start-hint">Take a breather, then go again or start something new.</p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button className="btn-main" disabled={busy} onClick={async () => { setBusy(true); try { await controls.start(connections, session.task, session.duration); await reload(); } finally { setBusy(false); } }}>
              {busy ? "Starting…" : `Another ${session.duration} min on “${session.task.length > 28 ? session.task.slice(0, 28) + "…" : session.task}”`}
            </button>
            <Link className="btn-quiet" href="/dashboard">See your progress</Link>
          </div>
          <hr style={{ border: 0, borderTop: "1px solid var(--line)", margin: "6px 0" }} />
          <h2 style={{ fontSize: 18 }}>Or start something new</h2>
        </>
      ) : (
        <>
          <Image src="/bodi/mood/mood-focus-256.webp" width={120} height={120} alt="" />
          <h1>Ready to lock in?</h1>
          <p className="start-hint">Pick one thing. Bodi keeps time and keeps you honest.</p>
        </>
      )}
      <StartForm conns={connections} onStarted={() => void reload()} idPrefix="lock" />
      <DeviceChips conns={connections} />
    </section>
  );
}

/** What's happened this session, in plain words. */
function SessionPanel({ live }: { live: Live }) {
  const since = Date.parse(live.session.startedAt) - 1000;
  const mine = live.events.filter((e) => Date.parse(e.occurredAt) >= since);
  const count = (t: string) => mine.filter((e) => e.type === t).length;
  const items = mine.map((e) => ({ e, text: friendly(e) })).filter((x): x is { e: PubEvent; text: string } => !!x.text).slice(-8).reverse();
  return (
    <section className="panel">
      <div className="panel-head"><h2>This session</h2></div>
      <div className="mini-stats">
        <div><strong>{count("browser_distraction")}</strong><span>Tab drifts</span></div>
        <div><strong>{count("phone_detected")}</strong><span>Phone pickups</span></div>
        <div><strong>{count("attention_drift")}</strong><span>Look-aways</span></div>
      </div>
      {items.length > 0 && (
        <ul className="activity" style={{ marginTop: 12 }}>
          {items.map(({ e, text }) => <li key={e.eventId}><time>{new Date(e.occurredAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</time><span>{text}</span></li>)}
        </ul>
      )}
    </section>
  );
}

function friendly(e: PubEvent): string | null {
  const d = e.data as Record<string, unknown>;
  switch (e.type) {
    case "session_started": return `Locked in for ${d.duration} min`;
    case "break_started": return `Took a ${d.duration ?? 5} min break`;
    case "break_ended": return "Back from the break";
    case "browser_distraction": return `Drifted to ${d.domain}`;
    case "phone_detected": return "Picked up your phone";
    case "attention_drift": return "Looked away for a while";
    case "user_refocused": return "Back on task";
    case "session_completed": return "Session complete";
    case "session_stopped": return "Session ended";
    case "agent_reply": return "Bodi finished a request";
    default: return null;
  }
}

// ---------- chat ----------
interface Msg { id: string; from: "me" | "bodi" | "sys"; text: string; cmd?: string; at: number; }
const newMsg = (from: Msg["from"], text: string): Msg => ({ id: crypto.randomUUID(), from, text, at: Date.now() });
const SEND = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;

function Chat({ live }: { live: Live }) {
  const key = `bodi.chat.${live.session.id}`;
  // Mounted only in the browser (after the first data load), so storage is safe to read here.
  const [msgs, setMsgs] = useState<Msg[]>(() => { try { return JSON.parse(sessionStorage.getItem(key) || "[]"); } catch { return []; } });
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const now = useNow();
  const online = chromeOnline(live.connections);
  const task = live.session.status === "active" || live.session.status === "break" ? live.session.task : "";
  // Bodi's replies (and failures) come from the live feed, matched to what we asked.
  const shown = useMemo(() => {
    const out: Msg[] = [];
    for (const m of msgs) {
      out.push(m);
      if (m.from !== "me" || !m.cmd || msgs.some((r) => r.from !== "me" && r.cmd === m.cmd)) continue;
      const reply = live.events.find((e) => e.type === "agent_reply" && e.data.commandId === m.cmd);
      const failed = live.events.find((e) => e.type === "command_acked" && e.data.id === m.cmd && e.data.status === "failed");
      if (reply) out.push({ id: reply.eventId, from: "bodi", text: String(reply.data.reply), cmd: m.cmd, at: Date.parse(reply.occurredAt) });
      else if (failed) out.push({ id: failed.eventId, from: "sys", text: "Bodi couldn’t finish that one. Try rephrasing it.", cmd: m.cmd, at: Date.parse(failed.occurredAt) });
      else if (now && now - m.at > 5 * 60_000) out.push({ id: `${m.cmd}-late`, from: "sys", text: "No answer from Chrome. Check it’s open and connected.", cmd: m.cmd, at: now });
    }
    return out;
  }, [msgs, live.events, now]);
  const waiting = shown.some((m) => m.from === "me" && m.cmd && !shown.some((r) => r.from !== "me" && r.cmd === m.cmd));
  useEffect(() => { if (shown.length) sessionStorage.setItem(key, JSON.stringify(shown.slice(-60))); }, [key, shown]);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [shown.length, waiting]);

  const send = async (raw: string) => {
    const t = raw.replace(/\s+/g, " ").trim().slice(0, 500);
    if (!t || sending) return;
    const mine = newMsg("me", t);
    setMsgs((m) => [...m, mine]); setText(""); setSending(true);
    try {
      const { id } = await controls.ask(task ? `${t} (I'm working on: ${task})` : t);
      setMsgs((m) => m.map((x) => x.id === mine.id ? { ...x, cmd: id } : x));
    } catch (e) {
      const msg = e instanceof ApiError && e.status === 409 ? "Connect Chrome first so Bodi can do this for you." : e instanceof ApiError && e.status === 429 ? "That’s a lot of requests. Give it a minute." : "That didn’t send. Try again.";
      setMsgs((m) => [...m, newMsg("sys", msg)]);
    } finally { setSending(false); }
  };
  const suggestions = task
    ? ["Open my notes for this", "Find a short video that explains this", "Close my distracting tabs", "Quiz me with one question"]
    : ["Open my notes", "Find a study playlist on YouTube", "What should I work on first?"];
  return (
    <section className="panel chat" aria-label="Chat with Bodi">
      <div className="chat-head">
        <Image src="/bodi/mood/mood-watch-256.webp" width={38} height={38} alt="" />
        <div><strong>Bodi</strong><span>{online ? "Can open sites and find things for you" : "Offline: connect Chrome to chat"}</span></div>
      </div>
      <div className="chat-log" ref={logRef} aria-live="polite">
        {!shown.length && <p className="msg bodi">Hi! Ask me a quick question, or to open something: “open my biology notes”, “find a video on enzymes”.</p>}
        {shown.map((m) => <p key={m.id} className={`msg ${m.from}`}>{m.from === "bodi" ? <MessageText text={m.text} /> : m.text}</p>)}
        {(waiting || sending) && <span className="typing" aria-label="Bodi is working"><i /><i /><i /></span>}
      </div>
      {!shown.length && online && <div className="chat-suggest">{suggestions.map((s) => <button key={s} type="button" onClick={() => void send(s)}>{s}</button>)}</div>}
      {!online && <p className="chat-off">Bodi works through Chrome. <Link className="link" href="/onboarding">Connect it</Link> to open sites and answer questions here.</p>}
      <form className="chat-form" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <label className="sr-only" htmlFor="chat-input">Message Bodi</label>
        <input id="chat-input" value={text} onChange={(e) => setText(e.target.value)} placeholder={online ? "Ask Bodi or tell it what to open" : "Connect Chrome to chat"} disabled={!online} maxLength={500} autoComplete="off" />
        <button aria-label="Send" disabled={!online || sending || !text.trim()}>{SEND}</button>
      </form>
    </section>
  );
}
