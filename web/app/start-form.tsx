"use client";
import { useState } from "react";
import { chromeOnline, controls } from "./app-client";
import { ApiError, type Conns } from "./lib-client";

const LENGTHS = [25, 45, 60];

/** Task + length + "let Bodi set up my tabs", then start. Used on the dashboard and the lock-in tab. */
export default function StartForm({ conns, onStarted, submitLabel = "Lock in", idPrefix = "start" }: { conns: Conns | null; onStarted: () => void; submitLabel?: string; idPrefix?: string }) {
  const [task, setTask] = useState("");
  const [minutes, setMinutes] = useState(25);
  const [custom, setCustom] = useState("");
  const [setup, setSetup] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const online = chromeOnline(conns);
  const duration = custom ? Math.min(90, Math.max(1, Math.round(Number(custom) || 0))) : minutes;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = task.replace(/\s+/g, " ").trim();
    if (!t || !duration) return;
    setBusy(true); setError(null);
    try {
      if (online && setup) await controls.startWithSetup(t, duration);
      else await controls.start(conns, t, duration);
      onStarted();
    } catch (err) {
      setError(err instanceof ApiError ? err.message.replace(/_/g, " ") : "Couldn't start. Check your connection and try again.");
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit}>
      <label className="sr-only" htmlFor={`${idPrefix}-task`}>What are you working on?</label>
      <input id={`${idPrefix}-task`} className="task-input" value={task} onChange={(e) => setTask(e.target.value)} maxLength={200}
        placeholder="What are you working on? e.g. Biology: cell respiration" autoComplete="off" required />
      <div className="seg-pick" role="group" aria-label="Session length">
        {LENGTHS.map((m) => <button key={m} type="button" aria-pressed={!custom && minutes === m} onClick={() => { setMinutes(m); setCustom(""); }}>{m} min</button>)}
        <label aria-label="Custom length in minutes"><input inputMode="numeric" pattern="[0-9]*" placeholder="Other" value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, "").slice(0, 2))} />min</label>
      </div>
      <div className="start-row">
        <label className="toggle">
          <input type="checkbox" checked={online && setup} disabled={!online} onChange={(e) => setSetup(e.target.checked)} />
          <span>{online ? "Let Bodi open the right tabs and block distractions" : "Connect Chrome to let Bodi set up your tabs"}</span>
        </label>
        <button className="btn-main" disabled={busy || !task.trim()}>{busy ? <><span className="spin" aria-hidden="true" /> Starting</> : submitLabel}</button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  );
}
