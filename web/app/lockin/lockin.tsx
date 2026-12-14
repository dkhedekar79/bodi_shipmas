"use client";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { usePlans } from "../planner/plans";
import { useEffect, useState } from "react";
import { AppShell, DeviceChips, PageSkeleton } from "../app-shell";
import { chromeOnline, clock, controls, minutesLabel, useLaunchTime, useLive, useNow, type Live } from "../app-client";
import { ApiError, type PubEvent } from "../lib-client";
import Sound from "../sound";
import StartForm from "../start-form";
import Chat from "../chat";

export default function LockIn() {
  const [quiet, setQuiet] = useState(false);
  const [tool, setTool] = useState<"chat" | "activity" | null>(null);
  const { me, live, offline, reload } = useLive(2000);
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setTool(null); setQuiet(false); }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  if (!me || !live) return <AppShell me={me} active="lockin"><PageSkeleton kind="lockin" label="Getting your session" /></AppShell>;
  const status = live.session.status;
  const running = status === "active" || status === "break";
  return (
    <AppShell me={me} active="lockin">
      {offline && <p className="offline-note" role="status">Can’t reach Bodi right now. Retrying…</p>}
      <div className="lock" data-quiet={quiet && running}>
        {running ? <Timer live={live} reload={reload} /> : <StartPanel owner={me.id} live={live} reload={reload} />}
        <div className="tools">
          <button aria-expanded={tool === "chat"} onClick={() => setTool(tool === "chat" ? null : "chat")}>
            <Image src="/bodi/scene/reel-bodi.webp" width={44} height={44} alt="" /> Ask Bodi
          </button>
          {running && <button aria-expanded={tool === "activity"} onClick={() => setTool(tool === "activity" ? null : "activity")}>Activity</button>}
          <Sound />
          {running && <button aria-pressed={quiet} onClick={() => { setQuiet(!quiet); setTool(null); }}>
            {quiet ? "Show controls" : "Hide controls"}
          </button>}
        </div>
        <div className="tool-pane" hidden={!tool || (!running && tool === "activity")}>
          <button className="close-tool" aria-label="Close panel" onClick={() => setTool(null)}>×</button>
          <div hidden={tool !== "chat"}><Chat key={live.session.id} live={live} /></div>
          {tool === "activity" && running && <SessionPanel live={live} />}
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
      <span className="status-pill" data-status={session.status}>{onBreak ? "On a break" : "In orbit · Focus"}</span>
      <h1>{session.task}</h1>
      <div className="timer-ring" data-status={session.status}>
        <svg viewBox="0 0 300 300" aria-hidden="true">
          <circle cx="150" cy="150" r="131" fill="none" stroke="#deefff80" strokeWidth="5" strokeDasharray="1 5.859" />
          <circle className="track" cx="150" cy="150" r="140" fill="none" strokeWidth="2" />
          <circle className="prog" cx="150" cy="150" r="140" fill="none" strokeWidth="2" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - pct)} />
          <circle className="beacon" cx="290" cy="150" r="4.5" fill="white" transform={`rotate(${360 * pct} 150 150)`}/>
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
      <p className="note">{chromeOnline(connections) ? "Chrome is keeping you on task." : <Link className="link" href="/devices">Connect Chrome for distraction blocking <span className="arrow-icon arrow-up" aria-hidden="true" /></Link>}</p>
    </section>
  );
}

function StartPanel({ owner, live, reload }: { owner: string; live: Live; reload: () => Promise<void> }) {
  const { session, connections } = live;
  const now = useNow();
  const justDone = session.status === "completed" && !!now && now - Date.parse(session.endsAt) < 30 * 60_000 && session.task !== "Getting started";
  const { plans, save } = usePlans(owner);
  const selected = useSearchParams().get("plan");
  const plan = plans.find(p => p.id === selected && p.task === session.task);
  const next = plans.find(p => !p.done && p.id !== selected);
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(false);
  const queued = useLaunchTime();
  const pending = queued && now - queued < 45000;
  const review = !pending && (justDone || plan);
  return (
    <section className="panel lock-start">
      {review ? (
        <>
          <Image src="/bodi/mood/mood-celebrate-256.webp" width={120} height={120} alt="" />
          <h1>{justDone ? `Nice work. That’s ${minutesLabel(session.duration)} done.` : "Session ended."}</h1>
          <p className="start-hint">{session.task}</p>
          <div className="recap">
            {plan && !plan.done && <button className="btn-main" onClick={() => {
              setFailed(!save(plans.map(p => p.id === plan.id ? { ...p, done:true } : p)));
            }}>Mark task complete</button>}
            {plan?.done && <span role="status">Task complete ✓</span>}
            {next && <Link className="btn-quiet" href={`/dashboard?plan=${next.id}`}>Next task · {next.minutes} min</Link>}
            <Link className="btn-quiet" href="/progress">See progress</Link>
          </div>
          {failed && <p role="alert">Couldn’t save to your planner. Check browser storage.</p>}
          <button className="link" onClick={() => setAgain(!again)}>{again ? "Clear task" : "Use the same task again"}</button>
        </>
      ) : (
        <>
          <Image src="/bodi/mood/mood-focus-256.webp" width={120} height={120} alt="" />
          <h1>Ready to lock in?</h1>
          <p className="start-hint">Choose one task and how long you want to focus.</p>
        </>
      )}
      <StartForm key={String(again)} initial={again ? { task:session.task, minutes:session.duration } : undefined} conns={connections} onStarted={reload} idPrefix="lock" />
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
