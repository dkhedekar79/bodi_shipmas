"use client";
// Where focus time actually went, as measured by the Chrome extension: working, distracted,
// idle (at the computer but doing nothing, e.g. AFK on an open tab) or away (screen locked).
import { useEffect, useState } from "react";
import { minutesLabel, type Activity, type FocusBlock, type Stats } from "./app-client";
import { api } from "./lib-client";

export const KINDS: { key: keyof Activity; label: string; hint: string }[] = [
  { key: "working", label: "Working", hint: "Typing, clicking, scrolling or reading" },
  { key: "distracted", label: "Distracted", hint: "Blocked sites, phone or look-aways" },
  { key: "idle", label: "Idle", hint: "No activity for 90 seconds or more" },
  { key: "away", label: "Away", hint: "Screen locked" },
];

const total = (a: Activity) => a.working + a.distracted + a.idle + a.away;
/** Seconds to a label: "45 s" under a minute, otherwise minutes. */
export const secondsLabel = (s: number) => (s < 60 ? `${Math.round(s)} s` : minutesLabel(Math.round(s / 60)));

/** One stacked bar of the four kinds. */
export function FocusBar({ activity, label }: { activity: Activity; label?: string }) {
  const sum = total(activity) || 1;
  return (
    <div className="focus-bar" role="img" aria-label={label ?? KINDS.map((k) => `${k.label} ${Math.round((activity[k.key] / sum) * 100)}%`).join(", ")}>
      {KINDS.map((k) => activity[k.key] > 0 && <i key={k.key} data-kind={k.key} style={{ width: `${(activity[k.key] / sum) * 100}%` }} />)}
    </div>
  );
}

/** Focus %, the bar and a legend with time in each kind. */
export function FocusBreakdown({ activity, focusPercent, title }: { activity: Activity; focusPercent: number | null; title?: string }) {
  return (
    <div className="focus-breakdown">
      <div className="focus-head">
        <strong>{focusPercent == null ? "–" : `${focusPercent}%`}</strong>
        <span>{title ?? "focused"}<small>{secondsLabel(activity.working)} actually working</small></span>
      </div>
      <FocusBar activity={activity} />
      <ul className="focus-legend">
        {KINDS.map((k) => (
          <li key={k.key} title={k.hint}><i data-kind={k.key} aria-hidden="true" /><span>{k.label}</span><b>{secondsLabel(activity[k.key])}</b></li>
        ))}
      </ul>
    </div>
  );
}

/** The panel on Progress: today and the last 7 days. */
export function FocusPanel({ stats }: { stats: Stats }) {
  const [range, setRange] = useState<"today" | "week">(total(stats.today.activity) > 0 ? "today" : "week");
  const s = stats[range];
  const measured = total(s.activity) > 0;
  return (
    <section className="panel focus-panel" aria-labelledby="focus-title">
      <div className="panel-head">
        <h2 id="focus-title">Where your focus went</h2>
        <div className="seg-toggle" role="group" aria-label="Range">
          <button type="button" aria-pressed={range === "today"} onClick={() => setRange("today")}>Today</button>
          <button type="button" aria-pressed={range === "week"} onClick={() => setRange("week")}>7 days</button>
        </div>
      </div>
      {measured ? <FocusBreakdown activity={s.activity} focusPercent={s.focusPercent} /> : (
        <p className="focus-empty">Nothing measured {range === "today" ? "today" : "this week"} yet. With the Chrome extension, Bodi tracks how much of each session you actually spend working, distracted, idle or away.</p>
      )}
    </section>
  );
}

/** The running session's measured time, refreshed every 30 s. */
export function useCurrentBlock(sessionKey: string) {
  const [block, setBlock] = useState<FocusBlock | null>(null);
  useEffect(() => {
    let stop = false;
    const load = () => api<{ blocks: FocusBlock[] }>(`/api/history?tz=${new Date().getTimezoneOffset()}`)
      .then((h) => { if (!stop) setBlock(h.blocks.find((b) => b.outcome === "in_progress") ?? null); })
      .catch(() => {});
    void load();
    const id = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30_000);
    return () => { stop = true; clearInterval(id); };
  }, [sessionKey]);
  return block;
}
