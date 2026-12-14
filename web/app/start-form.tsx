"use client";
import Link from "next/link";
import { useState } from "react";
import { chromeOnline, controls, markLaunchQueued, useLaunchTime, useNow } from "./app-client";
import { ApiError, type Conns } from "./lib-client";

const LENGTHS = [25, 45, 60];

/** Task + length + "let Bodi set up my tabs", then start. Used on the dashboard and the lock-in tab. */
export default function StartForm({ conns, onStarted, initial, submitLabel = "Launch session", idPrefix = "start" }: { conns: Conns | null; onStarted: (task: string) => void | Promise<void>; initial?: { task: string; minutes: number }; submitLabel?: string; idPrefix?: string }) {
  const [task, setTask] = useState(initial?.task ?? "");
  const [minutes, setMinutes] = useState(initial?.minutes ?? 25);
  const [custom, setCustom] = useState(initial && !LENGTHS.includes(initial.minutes) ? String(initial.minutes) : "");
  const [setup, setSetup] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const online = chromeOnline(conns);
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
      if (online && setup) {
        await controls.startWithSetup(t, duration);
        markLaunchQueued();
      } else if (await controls.start(conns, t, duration) === "chrome") {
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
        {waiting > 10000 && <p className="start-hint">Keep the paired browser open. <Link className="link" href="/devices">Check connection</Link></p>}
      </div>
    </div>
  );
  return (
    <form className="launch-form" onSubmit={submit}>
      {waiting >= 45000 && waiting < 300000 && <p role="status">Chrome hasn’t confirmed yet. Check your browser before retrying.</p>}
      <label className="task-label" htmlFor={`${idPrefix}-task`}>What are you working on?</label>
      <input id={`${idPrefix}-task`} className="task-input" value={task} onChange={(e) => setTask(e.target.value)} maxLength={200}
        placeholder="e.g. Review cell respiration" autoComplete="off" required />
      <div className="seg-pick" role="group" aria-label="Session length">
        {LENGTHS.map((m) => <button key={m} type="button" aria-pressed={!custom && minutes === m} onClick={() => { setMinutes(m); setCustom(""); }}>{m} min</button>)}
        <label aria-label="Custom length in minutes"><input aria-label="Custom minutes" type="number" min={1} max={90} inputMode="numeric" placeholder="Other" value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, "").slice(0, 2))} />min</label>
      </div>
      <div className="start-row">
        {online && <label className="toggle">
          <input type="checkbox" checked={online && setup} disabled={!online} onChange={(e) => setSetup(e.target.checked)} />
          <span>Open work tabs and block distractions</span>
        </label>}
        {!online && <span>Timer only · <Link className="link" href="/onboarding?step=chrome">Connect Chrome</Link> for blocking</span>}
        <button className="btn-main" disabled={busy || !task.trim()}>{busy ? <><span className="spin" aria-hidden="true" /> Starting</> : <>{submitLabel} <span className="arrow-icon arrow-up" aria-hidden="true" /></>}</button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  );
}
