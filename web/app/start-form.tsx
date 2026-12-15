"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { chromeOnline, controls, markLaunchQueued, useLaunchTime, useNow } from "./app-client";
import { suggest } from "./suggestions";
import type { FocusBlock } from "./app-client";
import { api, ApiError, type Conns } from "./lib-client";

const LENGTHS = [25, 45, 60];

/** Task + length + "let Bodi set up my tabs", then start. Used on the dashboard and the lock-in tab. */
export default function StartForm({ conns, onStarted, initial, onDraft, submitLabel = "Start orbit", idPrefix = "start" }: { conns: Conns | null; onStarted: (task: string) => void | Promise<void>; onDraft?: (task: string) => void; initial?: { task: string; minutes: number }; submitLabel?: string; idPrefix?: string }) {
  const [task, setTask] = useState(initial?.task ?? "");
  const [minutes, setMinutes] = useState(initial?.minutes ?? 25);
  const [custom, setCustom] = useState(initial && !LENGTHS.includes(initial.minutes) ? String(initial.minutes) : "");
  const [setup, setSetup] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const online = chromeOnline(conns);
  const [history, setHistory] = useState<FocusBlock[]>([]);
  const [draft, setDraft] = useState("");
  const [selected, select] = useState<string[]>([]);
  const advice = suggest(draft, history);
  useEffect(() => {
    let cancelled = false;
    api<{blocks: FocusBlock[]}>(`/api/history?tz=${new Date().getTimezoneOffset()}`)
      .then(r => { if (!cancelled) setHistory(r.blocks); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => {
      setDraft(task.trim());
      onDraft?.(task.trim());
    }, 420);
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
      if (online && setup) {
        await controls.startWithSetup(t, duration, selected.filter(action => draft === task.trim() && advice.actions.includes(action)));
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
        {waiting > 10000 && <p className="start-hint">Keep the paired browser open. <Link className="link" href="/account#devices">Check connection</Link></p>}
      </div>
    </div>
  );
  return (
    <form id={`${idPrefix}-orbit`} className="launch-form" onSubmit={submit}>
      {waiting >= 45000 && waiting < 300000 && <p role="status">Chrome hasn’t confirmed yet. Check your browser before retrying.</p>}
      <label className="task-label" htmlFor={`${idPrefix}-task`}>What do you want to get done?</label>
      <input id={`${idPrefix}-task`} className="task-input" value={task} onChange={(e) => {setTask(e.target.value); select([]);}} maxLength={200}
        placeholder="e.g. Review cell respiration" autoComplete="off" required />
      <div className="seg-pick" role="group" aria-label="Session length">
        {LENGTHS.map((m) => <button key={m} type="button" aria-pressed={!custom && minutes === m} onClick={() => { setMinutes(m); setCustom(""); }}>{m} min</button>)}
        <label aria-label="Custom length in minutes"><input aria-label="Custom minutes" type="number" min={1} max={90} inputMode="numeric" placeholder="Other" value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, "").slice(0, 2))} />min</label>
      </div>
      {draft.length > 2 && <aside className="advice" aria-label="Bodi’s suggestions" aria-live="polite">
        <strong>Bodi suggests</strong>
        <p>{advice.habit} {advice.tip}</p>
        <div>
          {advice.minutes && advice.minutes !== duration && <button type="button" onClick={() => {
            setMinutes(advice.minutes!);
            setCustom(LENGTHS.includes(advice.minutes!) ? "" : String(advice.minutes));
          }}>Use {advice.minutes} min</button>}
          {online && advice.actions.map(action => {
            const picked = selected.includes(action);
            return <button key={action} type="button" aria-pressed={picked} onClick={() => {
              setSetup(true);
              select(picked ? selected.filter(a => a !== action) : [...selected, action]);
            }}>{picked ? "✓" : "+"} {action}</button>;
          })}
        </div>
        {!online && <p>Connect Chrome and I can {advice.actions[0].replace(/^./, c => c.toLowerCase()).replace("my ", "your ")} for you.</p>}
      </aside>}
      <div className="start-row">
        {online && <label className="toggle">
          <input type="checkbox" checked={online && setup} disabled={!online} onChange={(e) => { setSetup(e.target.checked); select([]); }} />
          <span>Open work tabs and block distractions</span>
        </label>}
        {!online && <span>Timer only · <Link className="link" href="/onboarding?step=chrome">Connect Chrome</Link> for blocking</span>}
        <button className="btn-main" disabled={busy || !task.trim()}>{busy ? <><span className="spin" aria-hidden="true" /> Starting</> : <>{submitLabel} <span className="arrow-icon arrow-up" aria-hidden="true" /></>}</button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  );
}
