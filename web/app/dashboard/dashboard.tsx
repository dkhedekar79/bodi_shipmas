"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell, PageSkeleton, Spinner } from "../app-shell";
import { clock, greeting, minutesLabel, noWorkspace, useLive, useNow, type FocusBlock, type Stats } from "../app-client";
import { api, ApiError, type Conns } from "../lib-client";
import StartForm from "../start-form";

export default function Dashboard() {
  const { me, live, offline, reload } = useLive(4000);
  const [history, setHistory] = useState<{ blocks: FocusBlock[]; stats: Stats } | null>(null);
  const status = live?.session.status;
  const router = useRouter();
  useEffect(() => { if (me && !me.onboarded) router.replace("/onboarding"); }, [me, router]);
  // Reload history when a session starts or ends.
  useEffect(() => {
    let stop = false;
    const load = () => api<{ blocks: FocusBlock[]; stats: Stats }>(`/api/history?tz=${new Date().getTimezoneOffset()}`)
      .then((h) => { if (!stop) setHistory(h); })
      .catch((e) => { if (e instanceof ApiError && e.status === 401) noWorkspace(); });
    void load();
    const id = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30_000);
    return () => { stop = true; clearInterval(id); };
  }, [status]);

  if (!me || !live) return <AppShell me={me} active="dashboard"><PageSkeleton kind="dashboard" label="Loading your dashboard" /></AppShell>;
  const running = status === "active" || status === "break";
  const conns = live.connections;
  return (
    <AppShell me={me} active="dashboard">
      {offline && <p className="offline-note" role="status">Can’t reach Bodi right now. Retrying…</p>}
      <div className="dash-head">
        <div>
          <h1>{greeting()}{me.firstName ? `, ${me.firstName}` : ""}.</h1>
          <p>{new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}{history?.stats.streakDays ? ` · ${history.stats.streakDays}-day streak 🔥` : ""}</p>
        </div>
      </div>
      <div className="dash-grid">
        <div className="dash-col">
          {running ? <LiveCard task={live.session.task} status={status!} endsAt={live.session.endsAt} /> : (
            <section className="start-card" aria-labelledby="start-title">
              <Image className="mascot" src="/bodi/mood/mood-focus-256.webp" width={240} height={240} alt="" />
              <div><h2 id="start-title">Start a lock-in session</h2><p>Tell Bodi what you’re working on. It starts the timer, and can open your tabs and block what would distract you.</p></div>
              <StartForm conns={conns} onStarted={async () => { await reload(); router.push("/lockin"); }} />
            </section>
          )}
          <StatTiles stats={history?.stats} />
          <section className="panel" aria-labelledby="week-title">
            <div className="panel-head"><h2 id="week-title">Focus this week</h2><p>{history ? `${minutesLabel(history.stats.weekMinutes)} in ${history.stats.weekBlocks} session${history.stats.weekBlocks === 1 ? "" : "s"}` : ""}</p></div>
            {history ? <WeekChart days={history.stats.days} /> : <div style={{ height: 200 }} />}
          </section>
          <section className="panel" aria-labelledby="hist-title">
            <History blocks={history?.blocks ?? null} />
          </section>
        </div>
        <div className="dash-col">
          <SetupPanel conns={conns} />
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
          <section className="panel">
            <div className="panel-head"><h2>Tips</h2></div>
            <ul className="onb-steps" style={{ gap: 10 }}>
              <li><span>In the lock-in tab, ask Bodi to <em>“open my chemistry notes”</em> or <em>“find a video on osmosis”</em>.</span></li>
              <li><span>Text Bodi <em>“break”</em> for five minutes off. Vision pauses with you.</span></li>
              <li><span>Shorter blocks with breaks beat one long grind. Try 25 + 5.</span></li>
            </ul>
          </section>
        </div>
      </div>
    </AppShell>
  );
}

function LiveCard({ task, status, endsAt }: { task: string; status: string; endsAt: string }) {
  const now = useNow();
  const left = now ? Date.parse(endsAt) - now : 0;
  return (
    <section className="live-card" aria-label="Session in progress">
      <span className="pulse" aria-hidden="true" />
      <div><p>{status === "break" ? "On a break" : "Locked in on"}</p><h2>{task}</h2></div>
      <div style={{ display: "grid", gap: 10, justifyItems: "end" }}>
        <span className="live-time" aria-label="Time left">{now ? clock(left) : "--:--"}</span>
        <Link className="btn-main" href="/lockin">Return to lock-in</Link>
      </div>
    </section>
  );
}

function StatTiles({ stats }: { stats?: Stats }) {
  const tiles = [
    { label: "This week", value: stats ? minutesLabel(stats.weekMinutes) : "–", note: "focused" },
    { label: "Sessions", value: stats ? String(stats.weekBlocks) : "–", note: "this week" },
    { label: "Streak", value: stats ? `${stats.streakDays} day${stats.streakDays === 1 ? "" : "s"}` : "–", note: "in a row" },
    { label: "Focus score", value: stats?.focusScore != null ? `${stats.focusScore}%` : "–", note: "sessions with no drift" },
  ];
  return <div className="stats">{tiles.map((t) => <div className="stat" key={t.label}><span>{t.label}</span><strong>{t.value}</strong><small>{t.note}</small></div>)}</div>;
}

/** Seven columns of focus minutes. One series: no legend; value shown on hover/focus and on today. */
function WeekChart({ days }: { days: Stats["days"] }) {
  const [tip, setTip] = useState<number | null>(null);
  const max = Math.max(30, ...days.map((d) => d.minutes));
  const top = Math.ceil(max / 30) * 30;
  return (
    <div className="chart">
      <div className="chart-plot" role="img" aria-label={`Focus minutes for the last 7 days: ${days.map((d) => `${d.label} ${d.minutes} minutes`).join(", ")}`}>
        {days.map((d, i) => (
          <div key={d.date} className="chart-col" tabIndex={0} onMouseEnter={() => setTip(i)} onMouseLeave={() => setTip(null)} onFocus={() => setTip(i)} onBlur={() => setTip(null)}>
            {(i === days.length - 1 && d.minutes > 0 && tip === null) && <span className="val" style={{ bottom: `${(d.minutes / top) * 100}%` }}>{minutesLabel(d.minutes)}</span>}
            <div className={`bar${d.minutes ? "" : " is-empty"}`} style={{ height: d.minutes ? `${Math.max(3, (d.minutes / top) * 100)}%` : 2 }} />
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
          <span>Start your first lock-in above. Every session you finish shows up here.</span>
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
        <svg width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="18" fill="none" stroke="#e3ecee" strokeWidth="4" />
          <circle cx="22" cy="22" r="18" fill="none" stroke="#00879c" strokeWidth="4" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - pct)} /></svg>
        <span>{Math.round(pct * 100)}</span>
      </div>
      <div style={{ minWidth: 0 }}>
        <h4 title={b.task}>{b.task}</h4>
        <div className="meta">
          <span>{time(b.startedAt)}{b.endedAt ? `–${time(b.endedAt)}` : ""}</span>
          <span>{minutesLabel(b.focusMinutes)} of {minutesLabel(b.plannedMinutes)}</span>
          {b.breaks > 0 && <span>{b.breaks} break{b.breaks === 1 ? "" : "s"}</span>}
          <span>{parts.length ? parts.join(" · ") : "No distractions ✨"}</span>
        </div>
        {b.sites.length > 0 && <div className="sites">{b.sites.map((s) => <span key={s}>{s}</span>)}</div>}
      </div>
      <span className={`badge badge-${b.outcome}`}>{outcome}</span>
    </li>
  );
}

function SetupPanel({ conns }: { conns: Conns }) {
  const chrome = conns.extensionPaired && conns.extensionConnected;
  const items = [
    { on: chrome, title: "Chrome extension", text: chrome ? "Connected and checking in" : conns.extensionPaired ? "Paired, but Chrome looks closed" : "Not connected yet" },
    { on: !!conns.visionCalibrated, title: "Bodi Vision", text: conns.visionEnabled ? "Watching now" : conns.visionCalibrated ? "Calibrated. Turn it on when you lock in" : "Not calibrated" },
    { on: conns.phoneVerified, title: "Phone", text: conns.phoneVerified ? `Connected${conns.phoneLast4 ? ` · ending ${conns.phoneLast4}` : ""}` : "Not connected" },
  ];
  const missing = items.filter((i) => !i.on).length;
  return (
    <section className="panel" aria-labelledby="setup-title">
      <div className="panel-head"><h2 id="setup-title">Your setup</h2>{missing > 0 && <Link href="/onboarding">Finish setup</Link>}</div>
      <ul className="setup-list">
        {items.map((i) => <li key={i.title} data-on={i.on}><b>{i.on ? "✓" : "–"}</b><div><strong>{i.title}</strong><span>{i.text}</span></div>{!i.on && <Link href="/onboarding">Fix</Link>}</li>)}
      </ul>
    </section>
  );
}
