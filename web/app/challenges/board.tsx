"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { RankedChallenge, RankedMember } from "@/lib/challenges";
import {
  DAILY_TARGET_MINUTES, SCORE_WEIGHTS, UNMEASURED_CREDIT,
  type ChallengePeriod, type MemberStats, type ScoreComponent, type ScoreKey,
} from "@/lib/challenge-score";

// Categorical slots (validated for CVD on the board's dark surface); identity also carried by labels.
const SERIES: Record<ScoreKey, string> = {
  quality: "#338ced", volume: "#e76624", followThrough: "#00a888", control: "#d28e05", consistency: "#e24d8b",
};
const KEYS = Object.keys(SCORE_WEIGHTS) as ScoreKey[];
const ACTIVITY = [
  ["working", "Working"], ["distracted", "Distracted"], ["idle", "Idle"], ["away", "Away"],
] as const;
const PERIODS: { id: ChallengePeriod; label: string }[] = [{ id: "week", label: "Last 7 days" }, { id: "joined", label: "Since joining" }];
const PERIOD_KEY = "bodi.challenges.period";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
function minutes(total: number) {
  if (total < 60) return `${Math.round(total)}m`;
  const h = Math.floor(total / 60), m = Math.round(total % 60);
  return m ? `${h}h ${m}m` : `${h}h`;
}
const pct = (n: number | null) => n === null ? "–" : `${n}%`;
function ago(iso: string | null) {
  if (!iso) return "No focus yet";
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (mins < 2) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}
const displayName = (m: RankedMember, viewerId: string) => m.name || (m.id === viewerId ? "You" : "Bodi member");

export function GroupBoard({ group, viewerId }: { group: RankedChallenge; viewerId: string }) {
  const [period, setPeriod] = useState<ChallengePeriod>("week");
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [copyStatus, setCopyStatus] = useState("");
  useEffect(() => {
    const saved = localStorage.getItem(PERIOD_KEY);
    // Restores the viewer's saved choice after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved === "week" || saved === "joined") setPeriod(saved);
  }, []);
  const choose = (p: ChallengePeriod) => { setPeriod(p); localStorage.setItem(PERIOD_KEY, p); };

  const ranked = useMemo(() => {
    const list = [...group.members].sort((a, b) => b.stats[period].score - a.stats[period].score
      || b.stats[period].creditedMinutes - a.stats[period].creditedMinutes || b.lockIns - a.lockIns);
    // Equal scores share a rank.
    return list.map(m => ({
      member: m, s: m.stats[period],
      rank: 1 + list.filter(other => other.stats[period].score > m.stats[period].score).length,
    }));
  }, [group.members, period]);

  const active = group.members.filter(m => m.focusing).length;
  const you = group.members.find(m => m.id === viewerId);
  const code = group.inviteCode.match(/.{4}/g)!.join("-");
  const copy = async (kind: "link" | "code") => {
    const link = new URL("/challenges", window.location.origin);
    link.searchParams.set("invite", group.inviteCode);
    try {
      await navigator.clipboard.writeText(kind === "link" ? link.href : code);
      setCopyStatus(kind === "link" ? "Invite link copied." : "Invite code copied.");
    } catch {
      setCopyStatus("Copy the invite code from the field above.");
    }
  };
  const toggle = (id: string) => setOpen(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  return (
    <section className="challenge-board" aria-labelledby="challenge-title">
      <header className="challenge-board-header">
        <div>
          <h2 id="challenge-title">{group.name}</h2>
          <p>{plural(group.members.length, "member")} <span aria-hidden="true">·</span> <span className="challenge-presence" data-active={active > 0}>{active} focusing now</span></p>
        </div>
        <div className="challenge-board-actions">
          <div className="challenge-period" role="group" aria-label="Score period">
            {PERIODS.map(p => <button type="button" key={p.id} aria-pressed={period === p.id} onClick={() => choose(p.id)}>{p.label}</button>)}
          </div>
          <Link href="/lockin" className="btn-main">{you?.focusing ? "Return to focus" : "Lock in"}</Link>
        </div>
      </header>

      <GroupSummary ranked={ranked} active={active} />

      <div className="challenge-board-grid">
        <section className="challenge-ranking" aria-labelledby="challenge-ranking-title">
          <h3 id="challenge-ranking-title">Leaderboard</h3>
          <ol>
            {ranked.map(({ member, rank, s }) => {
              const isYou = member.id === viewerId;
              const name = displayName(member, viewerId);
              const expanded = open.has(member.id);
              const panel = `member-${group.id}-${member.id}`;
              return (
                <li key={member.id} data-open={expanded} data-you={isYou}>
                  <button type="button" className="challenge-row" aria-expanded={expanded} aria-controls={panel} onClick={() => toggle(member.id)}>
                    <span className="challenge-rank" data-top={rank <= 3 && s.score > 0 ? rank : undefined}>{rank}</span>
                    <span className="challenge-avatar" aria-hidden="true">{name.trim().slice(0, 1).toUpperCase()}</span>
                    <span className="challenge-member">
                      <strong>{name}{isYou && member.name && <small> (you)</small>}</strong>
                      <span className="challenge-member-meta">
                        {member.focusing ? <span className="challenge-presence" data-active="true">Focusing now</span> : <span>{ago(s.lastFocusAt)}</span>}
                        <span aria-hidden="true">·</span><span>{minutes(s.creditedMinutes)} focused</span>
                        {s.focusPercent !== null && <><span aria-hidden="true">·</span><span>{s.focusPercent}% focus</span></>}
                        {s.streakDays > 1 && <><span aria-hidden="true">·</span><span>{s.streakDays}-day streak</span></>}
                      </span>
                      <ScoreBar components={s.components} />
                    </span>
                    <ScoreRing score={s.score} />
                    <span className="challenge-chevron" aria-hidden="true" />
                  </button>
                  <div id={panel} hidden={!expanded}>
                    {expanded && <MemberDetail stats={s} lockIns={member.lockIns} />}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
        <aside className="challenge-side">
          <section className="challenge-invite" aria-labelledby="challenge-invite-title">
            <h3 id="challenge-invite-title">Invite friends</h3>
            <div className="field">
              <label htmlFor="challenge-share-code">Invite code</label>
              <input id="challenge-share-code" value={code} readOnly onFocus={event => event.currentTarget.select()} />
            </div>
            <div className="challenge-copy">
              <button type="button" className="btn-quiet" onClick={() => void copy("link")}>Copy link</button>
              <button type="button" className="btn-quiet" onClick={() => void copy("code")}>Copy code</button>
            </div>
            <p className="challenge-message" role="status">{copyStatus}</p>
          </section>
          <ScoreExplainer />
        </aside>
      </div>
    </section>
  );
}

type Ranked = { member: RankedMember; rank: number; s: MemberStats };

function GroupSummary({ ranked, active }: { ranked: Ranked[]; active: number }) {
  const total = ranked.reduce((sum, r) => sum + r.s.creditedMinutes, 0);
  const sessions = ranked.reduce((sum, r) => sum + r.s.sessions, 0);
  const measured = ranked.reduce((a, r) => ({ working: a.working + r.s.activity.working, all: a.all + r.s.activity.working + r.s.activity.distracted + r.s.activity.idle + r.s.activity.away }), { working: 0, all: 0 });
  const groupPercent = measured.all >= 60 ? Math.round((measured.working / measured.all) * 100) : null;
  const avg = ranked.length ? Math.round(ranked.reduce((sum, r) => sum + r.s.score, 0) / ranked.length) : 0;

  return (
    <dl className="challenge-tiles">
      <div><dt>Group focus time</dt><dd>{minutes(total)}</dd><small>{plural(sessions, "lock-in")}</small></div>
      <div><dt>Group focus %</dt><dd>{pct(groupPercent)}</dd>{groupPercent === null && <small>Unmeasured</small>}</div>
      <div><dt>Average score</dt><dd>{avg}<small> / 100</small></dd></div>
      <div><dt>Focusing now</dt><dd>{active}<small> / {ranked.length}</small></dd></div>
    </dl>
  );
}

const LABELS: Record<ScoreKey, string> = {
  quality: "Focus quality", volume: "Focus time", followThrough: "Follow-through", control: "Distraction control", consistency: "Consistency",
};

function ScoreBar({ components }: { components: ScoreComponent[] }) {
  const text = components.map(c => `${c.label} ${c.points.toFixed(1)} points${c.ratio === null ? " (not measured)" : ""}`).join(", ");
  return (
    <span className="challenge-scorebar" role="img" aria-label={`Score parts: ${text}`}>
      {components.filter(c => c.points > 0).map(c => (
        <i key={c.key} data-unmeasured={c.ratio === null} style={{ width: `${c.points}%`, background: SERIES[c.key] }} title={`${c.label}: ${c.points.toFixed(1)} pts${c.ratio === null ? " (not measured, 50%)" : ""}`} />
      ))}
    </span>
  );
}

function ScoreRing({ score }: { score: number }) {
  const r = 21, c = 2 * Math.PI * r;
  return (
    <span className="challenge-ring" role="img" aria-label={`Focus Score ${score} out of 100`}>
      <svg viewBox="0 0 50 50" aria-hidden="true">
        <circle cx="25" cy="25" r={r} className="track" />
        <circle cx="25" cy="25" r={r} className="value" strokeDasharray={`${(score / 100) * c} ${c}`} />
      </svg>
      <b>{score}</b>
    </span>
  );
}

function MemberDetail({ stats: s, lockIns }: { stats: MemberStats; lockIns: number }) {
  const measuredTotal = s.activity.working + s.activity.distracted + s.activity.idle + s.activity.away;
  const maxDay = Math.max(DAILY_TARGET_MINUTES, ...s.daily.map(d => d.minutes));
  const facts: [string, string][] = [
    ["Lock-ins", `${s.sessions}`],
    ["Finished on time", s.completionRate === null ? "–" : `${s.completed} (${s.completionRate}%)`],
    ["Stopped early", `${s.stopped}`],
    ["Avg session", s.averageSessionMinutes === null ? "–" : minutes(s.averageSessionMinutes)],
    ["Longest session", s.longestSessionMinutes ? minutes(s.longestSessionMinutes) : "–"],
    ["Best focus %", pct(s.bestFocusPercent)],
    ["Breaks taken", `${s.breaks}`],
    ["Current streak", plural(s.streakDays, "day")],
    ["Active days", `${s.activeDays} of ${s.days}`],
    ["Challenge points", plural(lockIns, "lock-in")],
  ];

  return (
    <div className="challenge-detail">
      <section className="challenge-breakdown" aria-label="Score breakdown">
        <h4>Score breakdown</h4>
        <table>
          <thead><tr><th scope="col">Part</th><th scope="col" className="num">Points</th></tr></thead>
          <tbody>
            {s.components.map(c => (
              <tr key={c.key}>
                <th scope="row">
                  <span className="challenge-part"><i style={{ background: SERIES[c.key] }} aria-hidden="true" />{c.label}</span>
                  {c.ratio === null && <small>Unmeasured</small>}
                </th>
                <td className="num"><b>{s.sessions ? c.points.toFixed(1) : "0"}</b><small> / {c.weight}</small></td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><th scope="row">Focus Score</th><td className="num"><b>{s.score}</b><small> / 100</small></td></tr></tfoot>
        </table>
      </section>

      <div className="challenge-detail-side">
        {measuredTotal >= 60 && (
          <section aria-label="Measured time">
            <h4>Measured time <small>{minutes(measuredTotal / 60)}</small></h4>
            <span className="challenge-split" role="img" aria-label={ACTIVITY.map(([k, l]) => `${l} ${minutes(s.activity[k] / 60)}`).join(", ")}>
              {ACTIVITY.map(([k, l]) => s.activity[k] > 0 && <i key={k} data-kind={k} style={{ width: `${(s.activity[k] / measuredTotal) * 100}%` }} title={`${l}: ${minutes(s.activity[k] / 60)}`} />)}
            </span>
            <ul className="challenge-split-legend">
              {ACTIVITY.map(([k, l]) => <li key={k} data-kind={k}><i aria-hidden="true" />{l}<b>{minutes(s.activity[k] / 60)}</b></li>)}
            </ul>
          </section>
        )}

        <section aria-label="Distractions">
          <h4>Distractions {s.distractionsPerHour !== null && <small>{s.distractionsPerHour}/h</small>}</h4>
          <ul className="challenge-distractions">
            <li><b>{s.distractions.tabs}</b>Blocked sites</li>
            <li><b>{s.distractions.phone}</b>Phone pickups</li>
            <li><b>{s.distractions.drift}</b>Attention drifts</li>
          </ul>
        </section>

        <section aria-label="Focus time over the last 7 days">
          <h4>Weekly focus <small>{DAILY_TARGET_MINUTES}m/day goal</small></h4>
          <div className="challenge-days" style={{ ["--goal" as string]: `${(DAILY_TARGET_MINUTES / maxDay) * 100}%` }}>
            {s.daily.map((d, i) => {
              const label = i === 6 ? "Today" : new Date(`${d.date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short" });
              return (
                <div key={d.date} className="challenge-day" title={`${label}: ${minutes(d.minutes)}${d.focusPercent === null ? "" : `, ${d.focusPercent}% focus`}`}>
                  <span><i style={{ height: `${(d.minutes / maxDay) * 100}%` }} data-met={d.minutes >= DAILY_TARGET_MINUTES} /></span>
                  <small>{label}</small>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <details className="challenge-session-stats">
        <summary>Session stats</summary>
        <dl className="challenge-facts">
          {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
      </details>
    </div>
  );
}

function ScoreExplainer() {
  const descriptions: Record<ScoreKey, string> = {
    quality: "Share of measured time spent working",
    volume: `Focus time toward ${DAILY_TARGET_MINUTES} min/day`,
    followThrough: "Lock-ins finished on time",
    control: "Distractions per measured hour",
    consistency: "Days you focused",
  };
  return (
    <details className="challenge-explainer">
      <summary>How scoring works</summary>
      <ul>
        {KEYS.map(k => (
          <li key={k}>
            <span className="challenge-part"><i style={{ background: SERIES[k] }} aria-hidden="true" />{LABELS[k]}<b>{SCORE_WEIGHTS[k]} pts</b></span>
            <small>{descriptions[k]}</small>
          </li>
        ))}
      </ul>
      <p className="challenge-note">Unmeasured parts earn {UNMEASURED_CREDIT * 100}% once you lock in. Use the Bodi extension to measure focus.</p>
    </details>
  );
}
