"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { chromeOnline, controls, markLaunchQueued, useLaunchTime, useNow } from "./app-client";
import { ApiError, type Conns } from "./lib-client";
import { openBodiPlan } from "./bodi-pet";

import { OrbitDial } from "./orbit-dial";
import { Icon } from "./instrument-icon";

const LENGTHS = [25, 45, 60];

/** Start a focus block from the dashboard or the lock-in tab. */
export default function StartForm({ conns, onStarted, initial, onDraft, submitLabel = "Start orbit", idPrefix = "start", preview = false }: { preview?: boolean; conns: Conns | null; onStarted: (task: string) => void | Promise<void>; onDraft?: (task: string) => void; initial?: { task: string; minutes: number }; submitLabel?: string; idPrefix?: string }) {
  const [task, setTask] = useState(initial?.task ?? "");
  const [minutes, setMinutes] = useState(initial?.minutes ?? 25);
  const [custom, setCustom] = useState(initial && !LENGTHS.includes(initial.minutes) ? String(initial.minutes) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const online = chromeOnline(conns);
  useEffect(() => {
    if (!onDraft) return;
    const timer = setTimeout(() => onDraft(task.trim()), 420);
    return () => clearTimeout(timer);
  }, [task, onDraft]);
  const queuedAt = useLaunchTime();
  const now = useNow();
  const waiting = queuedAt && now ? now - queuedAt : 0;
  const duration = custom ? Math.min(90, Math.max(1, Math.round(Number(custom) || 0))) : minutes;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = task.replace(/\s+/g, " ").trim();
    if (!t || !duration || busy) return;
    setBusy(true); setError(null);
    try {
      if (await controls.start(conns, t, duration) === "chrome") {
        markLaunchQueued();
      }
      await onStarted(t);
      setBusy(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message.replace(/_/g, " ") : "Couldn't start. Check your connection and try again.");
      setBusy(false);
    }
  };
  if (queuedAt && waiting < 45000) return (
    <div className="pending-launch" role="status">
      <span className="spin" aria-hidden="true" />
      <div>Waiting for Chrome to start the timer…
        {waiting > 10000 && <p className="start-hint">Keep the paired browser open. <Link className="link" href="/account#devices">Check connection</Link></p>}
      </div>
    </div>
  );
  return (
    <form id={`${idPrefix}-orbit`} className="launch-form" onSubmit={submit}>
      {waiting >= 45000 && waiting < 300000 && <p role="status">Chrome hasn’t confirmed yet. Check your browser before retrying.</p>}
      {preview && <OrbitDial status="preview" pct={duration/90} time={`${String(duration).padStart(2, "0")}:00`} caption="Focus time" />}
      <div className="composer">
        <label className="sr-only" htmlFor={`${idPrefix}-task`}>What do you want to get done?</label>
        <input id={`${idPrefix}-task`} className="task-input" value={task} onChange={(e) => setTask(e.target.value)} maxLength={200}
          placeholder="What do you want to get done?" autoComplete="off" required />
        <div className="start-row">
          <div className="seg-pick" role="group" aria-label="Session length">
            <Icon name="time" />
            {LENGTHS.map((m) => <button key={m} type="button" aria-pressed={!custom && minutes === m} onClick={() => { setMinutes(m); setCustom(""); }}>{m} min</button>)}
            <label><input aria-label="Custom minutes" type="number" min={1} max={90} inputMode="numeric" placeholder="Other" value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, "").slice(0, 2))} />{custom && " min"}</label>
          </div>
          <button className="btn-main" disabled={busy || !task.trim()}>{busy ? <><span className="spin" aria-hidden="true" /> Starting</> : <>{submitLabel} <Icon name="arrow" /></>}</button>
        </div>
      </div>
      {task.trim().length > 1 && <button type="button" className="btn-quiet bodi-plan-btn" disabled={busy || !duration}
        onClick={() => openBodiPlan({ task: task.replace(/\s+/g, " ").trim(), minutes: duration })}>
        <Icon name="star" /> See what Bodi can do for you
      </button>}
      <span className="blocking-note">{online ? "Distraction blocking is on during focus." : <>Timer only · <Link className="link" href="/onboarding?step=chrome">Connect Chrome</Link> for blocking</>}</span>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  );
}
