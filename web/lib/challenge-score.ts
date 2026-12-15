// Group challenge stats: turns one member's recorded focus history into a Focus Score (0-100) with a
// breakdown of how every point was earned. Pure, so it is unit-tested; the API feeds it each member's events.
//
// The score blends five signals. A signal Bodi couldn't measure yet (for example focus % when a member
// has only used the timer) counts at a neutral 50%, so a missing sensor neither wins nor loses the
// board, and the breakdown says so. Measuring with the extension is how to beat 50%.

import { ACTIVITY_KINDS, buildBlocks, focusPercent, type Activity, type FocusBlock, type HistoryEvent } from "./history";

export type ChallengePeriod = "week" | "joined";
export const CHALLENGE_PERIODS: ChallengePeriod[] = ["week", "joined"];
/** The longest history a "since joining" board looks back over. */
export const MAX_LOOKBACK_DAYS = 30;
/** Focus time a member needs each day for full volume points. */
export const DAILY_TARGET_MINUTES = 60;
/** Share of a part's points given while Bodi can't measure it. */
export const UNMEASURED_CREDIT = 0.5;
/** Distractions per focused hour at which distraction control reaches zero. */
export const DISTRACTION_CEILING_PER_HOUR = 6;

export type ScoreKey = "quality" | "volume" | "followThrough" | "control" | "consistency";
export const SCORE_WEIGHTS: Record<ScoreKey, number> = { quality: 35, volume: 25, followThrough: 15, control: 15, consistency: 10 };

export interface ScoreComponent {
  key: ScoreKey;
  label: string;
  /** Points out of the component's base weight. */
  weight: number;
  /** 0-1 share of this component earned, or null when there is no data for it yet. */
  ratio: number | null;
  /** Points this component adds to the score (they sum to the score). Unmeasured parts get UNMEASURED_CREDIT. */
  points: number;
  /** How the ratio was worked out, in words. */
  detail: string;
}

export interface MemberStats {
  score: number;
  components: ScoreComponent[];
  /** Days covered by the period. */
  days: number;
  focusMinutes: number;
  /** Minutes that count toward Focus time: measured working time, or timer time where nothing was measured. */
  creditedMinutes: number;
  sessions: number;
  completed: number;
  stopped: number;
  inProgress: number;
  completionRate: number | null;
  /** Measured time in seconds, from the Chrome extension. */
  activity: Activity;
  focusPercent: number | null;
  measuredMinutes: number;
  distractions: { tabs: number; phone: number; drift: number; total: number };
  distractionsPerHour: number | null;
  breaks: number;
  activeDays: number;
  streakDays: number;
  longestSessionMinutes: number;
  averageSessionMinutes: number | null;
  bestFocusPercent: number | null;
  lastFocusAt: string | null;
  /** Focus minutes and measured focus % for each of the last 7 days (UTC days), oldest first. */
  daily: { date: string; minutes: number; focusPercent: number | null }[];
}

const DAY = 86400_000;
const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const sumActivity = (a: Activity) => ACTIVITY_KINDS.reduce((s, k) => s + a[k], 0);

/** When a period starts: 7 days ago, or when the member joined (at most MAX_LOOKBACK_DAYS ago). */
export function periodStart(period: ChallengePeriod, joinedAt: string | undefined, now: number): number {
  const cap = now - (period === "week" ? 7 : MAX_LOOKBACK_DAYS) * DAY;
  if (period === "week") return cap;
  const joined = joinedAt ? Date.parse(joinedAt) : NaN;
  return Number.isFinite(joined) ? Math.max(cap, joined) : now - 7 * DAY;
}

/** Turns a member's raw events into blocks. The member's task names never leave this function's caller. */
export function memberBlocks(events: HistoryEvent[], focusing: boolean, now: number): FocusBlock[] {
  let task = "";
  for (const e of events) if (e.type === "session_started") task = String(e.data.task ?? "Focus").slice(0, 200);
  return buildBlocks(events, now, focusing ? { status: "active", task } : null);
}

export function memberStats(blocks: FocusBlock[], start: number, now: number): MemberStats {
  const inPeriod = blocks.filter((b) => Date.parse(b.startedAt) >= start && Date.parse(b.startedAt) <= now);
  const days = Math.max(1, Math.min(MAX_LOOKBACK_DAYS, Math.ceil((now - start) / DAY)));
  const activity: Activity = { working: 0, distracted: 0, idle: 0, away: 0 };
  const distractions = { tabs: 0, phone: 0, drift: 0, total: 0 };
  // Distractions are only seen while the extension runs, so control is judged on measured blocks.
  let measuredFocus = 0, measuredDistractions = 0;
  let focusMinutes = 0, credited = 0, breaks = 0, longest = 0, best: number | null = null;
  const minutesByDay = new Map<string, number>();
  const activityByDay = new Map<string, Activity>();
  for (const b of inPeriod) {
    focusMinutes += b.focusMinutes;
    breaks += b.breaks;
    longest = Math.max(longest, b.focusMinutes);
    for (const k of ["tabs", "phone", "drift", "total"] as const) distractions[k] += b.distractions[k];
    const key = dayKey(Date.parse(b.startedAt));
    minutesByDay.set(key, (minutesByDay.get(key) ?? 0) + b.focusMinutes);
    // Measured working time is the truth when the extension measured the block; the timer is the fallback.
    const measured = !!b.activity && sumActivity(b.activity) >= 60;
    credited += measured ? b.activity!.working / 60 : b.focusMinutes;
    if (measured) { measuredFocus += b.focusMinutes; measuredDistractions += b.distractions.total; }
    if (b.activity) {
      const day = activityByDay.get(key) ?? { working: 0, distracted: 0, idle: 0, away: 0 };
      for (const k of ACTIVITY_KINDS) { activity[k] += b.activity[k]; day[k] += b.activity[k]; }
      activityByDay.set(key, day);
    }
    if (b.focusPercent !== null) best = Math.max(best ?? 0, b.focusPercent);
  }
  const finished = inPeriod.filter((b) => b.outcome !== "in_progress");
  const completed = finished.filter((b) => b.outcome === "completed").length;
  const measuredMinutes = Math.round(sumActivity(activity) / 60);
  const percent = focusPercent(activity);
  const creditedMinutes = Math.round(credited);
  const perHour = measuredFocus >= 15 ? measuredDistractions / (measuredFocus / 60) : null;

  let streak = 0;
  for (let i = minutesByDay.has(dayKey(now)) ? 0 : 1; i < 400; i++) {
    if (minutesByDay.has(dayKey(now - i * DAY))) streak++;
    else break;
  }
  const activeDays = [...minutesByDay.keys()].length;
  const target = DAILY_TARGET_MINUTES * days;

  const ratios: Record<ScoreKey, { ratio: number | null; detail: string }> = {
    quality: percent === null
      ? { ratio: null, detail: "Not measured yet, so it counts at 50%. Lock in with the Bodi extension running to track working time." }
      : { ratio: percent / 100, detail: `${Math.round(activity.working / 60)} of ${measuredMinutes} measured minutes spent working (${percent}%).` },
    volume: { ratio: clamp01(creditedMinutes / target), detail: `${creditedMinutes} of ${target} focused minutes (${DAILY_TARGET_MINUTES} a day for ${days} ${days === 1 ? "day" : "days"}).` },
    followThrough: finished.length
      ? { ratio: completed / finished.length, detail: `${completed} of ${finished.length} lock-ins finished on time.` }
      : { ratio: null, detail: "No finished lock-ins yet, so it counts at 50%." },
    control: perHour === null
      ? { ratio: null, detail: "Needs 15 minutes measured by the Bodi extension; counts at 50% until then." }
      : {
        ratio: clamp01(1 - perHour / DISTRACTION_CEILING_PER_HOUR),
        detail: `${measuredDistractions} ${measuredDistractions === 1 ? "distraction" : "distractions"} in ${measuredFocus} measured min (${perHour.toFixed(1)} an hour; ${DISTRACTION_CEILING_PER_HOUR}+ an hour scores zero).`,
      },
    consistency: { ratio: clamp01(activeDays / Math.min(days, 7)), detail: `Focused on ${activeDays} of ${Math.min(days, 7)} days${days > 7 ? " (best 7-day pace)" : ""}.` },
  };
  const labels: Record<ScoreKey, string> = {
    quality: "Focus quality", volume: "Focus time", followThrough: "Follow-through", control: "Distraction control", consistency: "Consistency",
  };
  const components: ScoreComponent[] = (Object.keys(SCORE_WEIGHTS) as ScoreKey[]).map((key) => {
    const { ratio, detail } = ratios[key];
    // No focus at all scores zero, whatever else is true.
    const points = inPeriod.length ? (ratio ?? UNMEASURED_CREDIT) * SCORE_WEIGHTS[key] : 0;
    return { key, label: labels[key], weight: SCORE_WEIGHTS[key], ratio, points: Math.round(points * 10) / 10, detail };
  });
  const score = Math.round(components.reduce((s, c) => s + c.points, 0));

  const daily: MemberStats["daily"] = [];
  for (let i = 6; i >= 0; i--) {
    const key = dayKey(now - i * DAY);
    const a = activityByDay.get(key);
    daily.push({ date: key, minutes: minutesByDay.get(key) ?? 0, focusPercent: a ? focusPercent(a) : null });
  }
  const last = inPeriod.reduce<string | null>((latest, b) => {
    const at = b.endedAt ?? (b.outcome === "in_progress" ? new Date(now).toISOString() : b.startedAt);
    return !latest || at > latest ? at : latest;
  }, null);

  return {
    score, components, days, focusMinutes, creditedMinutes, sessions: inPeriod.length, completed,
    stopped: finished.length - completed, inProgress: inPeriod.length - finished.length,
    completionRate: finished.length ? Math.round((completed / finished.length) * 100) : null,
    activity, focusPercent: percent, measuredMinutes, distractions,
    distractionsPerHour: perHour === null ? null : Math.round(perHour * 10) / 10,
    breaks, activeDays, streakDays: streak, longestSessionMinutes: longest,
    averageSessionMinutes: inPeriod.length ? Math.round(focusMinutes / inPeriod.length) : null,
    bestFocusPercent: best, lastFocusAt: last, daily,
  };
}
