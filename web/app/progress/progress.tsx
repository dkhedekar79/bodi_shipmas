"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell, PageSkeleton, Spinner } from "../app-shell";
import { minutesLabel, noWorkspace, useLive, type FocusBlock, type Stats } from "../app-client";
import { api, ApiError } from "../lib-client";
import { FocusBar, FocusPanel } from "../focus-breakdown";


export default function Progress() {
  const { me, live, offline } = useLive(4000);
  const [history, setHistory] = useState<{ blocks: FocusBlock[]; stats: Stats } | null>(null);
  const [failed, setFailed] = useState(false);
  const status = live?.session.status;
  const router = useRouter();
  useEffect(() => { if (me && !me.onboarded) router.replace("/onboarding"); }, [me, router]);
  // Reload history when a session starts or ends.
  useEffect(() => {
    let stop = false;
    const load = () => api<{ blocks: FocusBlock[]; stats: Stats }>(`/api/history?tz=${new Date().getTimezoneOffset()}`)
      .then((h) => { if (!stop) { setHistory(h); setFailed(false); } })
      .catch((e) => { if (!stop) setFailed(true); if (e instanceof ApiError && e.status === 401) noWorkspace(); });
    void load();
    const id = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30_000);
    return () => { stop = true; clearInterval(id); };
  }, [status]);

  if (!me || !live) return <AppShell me={me} active="progress"><PageSkeleton kind="dashboard" label="Loading progress" /></AppShell>;
  return (
    <AppShell me={me} active="progress">
      <div className="logbook">
        <p className="eyebrow">Flight log</p>
        <h1>Your progress</h1>
        {(offline || failed) && <p role="status">Couldn’t refresh your history. Retrying…</p>}
        <StatTiles stats={history?.stats} />
        {history && <FocusPanel stats={history.stats} />}
        {history && <div className="insights">
          <section className="panel" aria-labelledby="week-title">
            <div className="panel-head"><h2 id="week-title">Last 7 days</h2><p>Focus time</p></div>
            <WeekChart days={history.stats.days} />
          </section>
          {history && history.stats.topTasks.length > 0 && (
            <section className="panel" aria-labelledby="top-title">
              <div className="panel-head"><h2 id="top-title">What you worked on</h2><p>Last 7 days</p></div>
              <ul className="top-tasks">
                {history.stats.topTasks.map((t) => (
                  <li key={t.task}><div className="row"><span>{t.task}</span><span>{minutesLabel(t.minutes)}</span></div>
                    <div className="track"><i style={{ width: `${Math.max(4, (t.minutes / Math.max(1, history.stats.topTasks[0].minutes)) * 100)}%` }} /></div></li>
                ))}
              </ul>
            </section>
          )}
        </div>}
        <section className="panel" aria-labelledby="hist-title">
          <History blocks={history?.blocks ?? null} />
        </section>
      </div>
    </AppShell>
  );
}

function StatTiles({ stats }: { stats?: Stats }) {
  const tiles = [
    { label: "Focus time", value: stats ? minutesLabel(stats.weekMinutes) : "–", note: "last 7 days" },
    { label: "Sessions", value: stats ? String(stats.weekBlocks) : "–", note: "last 7 days" },
    { label: "Streak", value: stats ? `${stats.streakDays} day${stats.streakDays === 1 ? "" : "s"}` : "–", note: "in a row" },
    stats?.week.focusPercent != null
      ? { label: "Focused", value: `${stats.week.focusPercent}%`, note: `${minutesLabel(stats.week.workingMinutes)} actually working` }
      : { label: "Focus score", value: stats?.focusScore != null ? `${stats.focusScore}%` : "–", note: "sessions with no drift" },
  ];
  return <div className="stats">{tiles.map((t) => <div className="stat" key={t.label}><span>{t.label}</span><strong>{t.value}</strong><small>{t.note}</small></div>)}</div>;
}

/** Plot one waypoint per day with the same scale for the line and its labels. */
function WeekChart({ days }: { days: Stats["days"] }) {
  const [tip, setTip] = useState<number | null>(null);
  const max = Math.max(30, ...days.map((d) => d.minutes));
  const top = Math.ceil(max / 30) * 30;
  const points = days.map((d, i) => `${i + .5},${top - d.minutes}`).join(" ");
  return (
    <div className="chart">
      <div className="chart-plot" role="group" aria-label={`Focus minutes for the last 7 days: ${days.map((d) => `${d.label} ${d.minutes} minutes`).join(", ")}`}>
        <svg viewBox={`0 0 ${days.length} ${top}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="week-fill" x2="0" y2="1">
              <stop stopColor="#9891ff" stopOpacity={.32} />
              <stop offset="1" stopColor="#9086ff" stopOpacity={.02} />
            </linearGradient>
          </defs>
          <polygon points={`.5,${top} ${points} ${days.length - .5},${top}`} fill="url(#week-fill)" />
          <polyline points={points} stroke="#bbb6ff" strokeWidth={1.6} vectorEffect="non-scaling-stroke" fill="none" />
        </svg>
        {days.map((d, i) => (
          <div key={d.date} className="chart-col" tabIndex={0} role="group" aria-label={`${d.label}, ${minutesLabel(d.minutes)}`} onMouseEnter={() => setTip(i)} onMouseLeave={() => setTip(null)} onFocus={() => setTip(i)} onBlur={() => setTip(null)}>
            {(i === days.length - 1 && d.minutes > 0 && tip === null) && <span className="val" style={{ bottom: `${(d.minutes / top) * 100}%` }}>{minutesLabel(d.minutes)}</span>}
            <div className="waypoint" data-active={!!d.minutes} style={{ bottom: `${100 * d.minutes / top}%` }} />
            {tip === i && (
              <div className={`chart-tip${i >= days.length - 2 ? " edge" : ""}`} style={{ left: "50%", bottom: `calc(${Math.max(3, (d.minutes / top) * 100)}% + 8px)` }}>
                <b>{minutesLabel(d.minutes)}</b>{d.blocks} session{d.blocks === 1 ? "" : "s"} · {d.label}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="chart-x" aria-hidden="true">{days.map((d) => <span key={d.date}>{d.label}</span>)}</div>
      <table className="sr-only"><caption>Focus minutes by day</caption><thead><tr><th>Day</th><th>Minutes</th><th>Sessions</th></tr></thead>
        <tbody>{days.map((d) => <tr key={d.date}><td>{d.label}</td><td>{d.minutes}</td><td>{d.blocks}</td></tr>)}</tbody></table>
    </div>
  );
}

function dayLabel(iso: string) {
  const d = new Date(iso), today = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(today) - start(d)) / 86400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return d.toLocaleDateString(undefined, { weekday: "long" });
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

function History({ blocks }: { blocks: FocusBlock[] | null }) {
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(20);
  const filtered = useMemo(() => (blocks ?? []).filter((b) => b.task.toLowerCase().includes(q.trim().toLowerCase())), [blocks, q]);
  const groups = useMemo(() => {
    const out: { label: string; items: FocusBlock[] }[] = [];
    for (const b of filtered.slice(0, shown)) {
      const label = dayLabel(b.startedAt);
      if (out.at(-1)?.label === label) out.at(-1)!.items.push(b); else out.push({ label, items: [b] });
    }
    return out;
  }, [filtered, shown]);
  return (
    <>
      <div className="panel-head" style={{ marginBottom: 10 }}><h2 id="hist-title">Your sessions</h2><p>{blocks ? `${blocks.length} total` : ""}</p></div>
      {blocks && blocks.length > 0 && (
        <div className="history-tools"><label className="sr-only" htmlFor="hist-q">Search sessions</label>
          <input id="hist-q" type="search" placeholder="Search by task" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      )}
      {!blocks ? <Spinner label="Loading sessions" /> : !blocks.length ? (
        <div className="empty">
          <Image src="/bodi/mood/mood-peek-256.webp" width={220} height={220} alt="" />
          <strong>No sessions yet</strong>
          <span>Finished sessions appear here. <Link className="link" href="/dashboard">Start your first session</Link></span>
        </div>
      ) : !filtered.length ? <div className="empty"><span>No sessions match “{q}”.</span></div> : (
        <>
          {groups.map((g) => (
            <div className="day-group" key={g.label}>
              <h3>{g.label}</h3>
              <ul className="blocks">{g.items.map((b) => <BlockRow key={b.id} b={b} />)}</ul>
            </div>
          ))}
          {filtered.length > shown && <div style={{ marginTop: 14, textAlign: "center" }}><button type="button" className="btn-quiet" onClick={() => setShown((n) => n + 20)}>Show more</button></div>}
        </>
      )}
    </>
  );
}

function BlockRow({ b }: { b: FocusBlock }) {
  const pct = Math.min(1, b.focusMinutes / Math.max(1, b.plannedMinutes));
  const C = 2 * Math.PI * 18;
  const d = b.distractions;
  const parts = [d.tabs && `${d.tabs} tab switch${d.tabs === 1 ? "" : "es"}`, d.phone && `${d.phone} phone pickup${d.phone === 1 ? "" : "s"}`, d.drift && `${d.drift} look-away${d.drift === 1 ? "" : "s"}`].filter(Boolean);
  const outcome = { completed: "Completed", stopped: "Ended early", in_progress: "In progress" }[b.outcome];
  return (
    <li className="block">
      <div className="block-ring" aria-hidden="true">
        <svg width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="18" fill="none" stroke="#ffffff22" strokeWidth="4" />
          <circle cx="22" cy="22" r="18" fill="none" stroke="#a6daff" strokeWidth="4" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - pct)} /></svg>
        <span>{Math.round(pct * 100)}</span>
      </div>
      <div style={{ minWidth: 0 }}>
        <h4 title={b.task}>{b.task}</h4>
        <div className="meta">
          <span>{time(b.startedAt)}{b.endedAt ? `–${time(b.endedAt)}` : ""}</span>
          <span>{minutesLabel(b.focusMinutes)} of {minutesLabel(b.plannedMinutes)}</span>
          {b.breaks > 0 && <span>{b.breaks} break{b.breaks === 1 ? "" : "s"}</span>}
          {b.focusPercent != null && <span className="focus-pct">{b.focusPercent}% focused</span>}
          <span>{parts.length ? parts.join(" · ") : "No distractions logged"}</span>
        </div>
        {b.activity && b.focusPercent != null && <FocusBar activity={b.activity} />}
        {b.sites.length > 0 && <div className="sites">{b.sites.map((s) => <span key={s}>{s}</span>)}</div>}
      </div>
      <span className={`badge badge-${b.outcome}`}>{outcome}</span>
    </li>
  );
}
