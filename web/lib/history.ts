// Turns a user's recorded events into focus blocks and dashboard stats. Pure, so it is unit-tested.
// A block starts with session_started and ends with session_completed / session_stopped / the next
// start of a different task. A break in the middle that resumes the same task stays one block.

export interface HistoryEvent { type: string; data: Record<string, unknown>; occurred_at: string; session_id?: string; }
/** Seconds of a session's focus time, as measured by the Chrome extension (see extension/lib/activity.js). */
export interface Activity { working: number; distracted: number; idle: number; away: number }
export const ACTIVITY_KINDS = ["working", "distracted", "idle", "away"] as const;
export interface FocusBlock {
  id: string; task: string; plannedMinutes: number; startedAt: string; endedAt: string | null;
  focusMinutes: number; breaks: number; outcome: "completed" | "stopped" | "in_progress";
  distractions: { tabs: number; phone: number; drift: number; total: number }; sites: string[];
  /** Where the time went, when the extension measured it; null for timer-only sessions. */
  activity: Activity | null;
  /** Share of measured time spent actually working (0-100), or null with under a minute measured. */
  focusPercent: number | null;
}
export interface ActivitySummary { activity: Activity; focusPercent: number | null; workingMinutes: number }
export interface HistoryStats {
  weekMinutes: number; weekBlocks: number; totalMinutes: number; totalBlocks: number;
  streakDays: number; focusScore: number | null; completedRate: number | null;
  days: { date: string; label: string; minutes: number; blocks: number }[];
  topTasks: { task: string; minutes: number }[];
  /** Measured working, distracted, idle and away time for today and the last 7 days. */
  today: ActivitySummary; week: ActivitySummary;
}

export const HISTORY_TYPES = ["session_started", "session_completed", "session_stopped", "break_started", "break_ended",
  "browser_distraction", "phone_detected", "attention_drift"];

const MIN = 60_000;
const RESUME_WINDOW = 40 * MIN;
// The extension reports measured time every minute or so; a last report can land just after the block ends.
const LATE_ACTIVITY = 5 * MIN;

const emptyActivity = (): Activity => ({ working: 0, distracted: 0, idle: 0, away: 0 });
export function focusPercent(a: Activity | null): number | null {
  if (!a) return null;
  const total = a.working + a.distracted + a.idle + a.away;
  return total >= 60 ? Math.round((a.working / total) * 100) : null;
}
function summarize(blocks: FocusBlock[]): ActivitySummary {
  const activity = emptyActivity();
  for (const b of blocks) if (b.activity) for (const k of ACTIVITY_KINDS) activity[k] += b.activity[k];
  return { activity, focusPercent: focusPercent(activity), workingMinutes: Math.round(activity.working / 60) };
}

export function buildBlocks(events: HistoryEvent[], now = Date.now(), live?: { status: string; task: string } | null): FocusBlock[] {
  const sorted = [...events].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  const blocks: (FocusBlock & { segStart: number | null; planEnd: number; onBreakSince: number | null })[] = [];
  let open: (typeof blocks)[number] | null = null;
  const t = (e: HistoryEvent) => Date.parse(e.occurred_at);

  const closeSegment = (at: number) => {
    if (open && open.segStart !== null) {
      open.focusMinutes += Math.max(0, Math.min(at, open.planEnd) - open.segStart) / MIN;
      open.segStart = null;
    }
  };
  const finish = (at: number, outcome: FocusBlock["outcome"]) => {
    if (!open) return;
    closeSegment(at);
    open.endedAt = new Date(at).toISOString();
    open.outcome = outcome;
    open = null;
  };

  for (const e of sorted) {
    const at = t(e);
    switch (e.type) {
      case "session_started": {
        const task = String(e.data.task ?? "Focus").slice(0, 200);
        const minutes = Math.max(1, Math.min(90, Number(e.data.duration) || 25));
        // Coming back from a break to the same task continues the same block.
        if (open && open.task === task && open.onBreakSince !== null && at - open.onBreakSince < RESUME_WINDOW) {
          open.segStart = at; open.planEnd = at + minutes * MIN; open.onBreakSince = null;
          break;
        }
        if (open) finish(at, at >= open.planEnd - MIN ? "completed" : "stopped");
        // Setup placeholders ("Setting up Bodi") aren't real study sessions.
        if (/^(setting up bodi|getting started)$/i.test(task)) break;
        open = {
          id: `${e.session_id ?? "s"}:${at}`, task, plannedMinutes: minutes, startedAt: e.occurred_at, endedAt: null,
          focusMinutes: 0, breaks: 0, outcome: "in_progress", distractions: { tabs: 0, phone: 0, drift: 0, total: 0 }, sites: [],
          activity: null, focusPercent: null, segStart: at, planEnd: at + minutes * MIN, onBreakSince: null,
        };
        blocks.push(open);
        break;
      }
      case "break_started":
        if (open) { closeSegment(at); open.breaks++; open.onBreakSince = at; }
        break;
      case "break_ended":
        // A block that ran to its end and then took its break is done.
        if (open && open.segStart === null) finish(open.onBreakSince ?? at, "completed");
        break;
      case "activity": {
        const last = blocks.at(-1);
        const target = open ?? (last?.endedAt && at - Date.parse(last.endedAt) < LATE_ACTIVITY ? last : null);
        if (!target) break;
        const a = (target.activity ??= emptyActivity());
        for (const k of ACTIVITY_KINDS) a[k] += Math.max(0, Math.min(3600, Number(e.data[k]) || 0));
        break;
      }
      case "session_completed": finish(at, "completed"); break;
      case "session_stopped": finish(at, "stopped"); break;
      case "browser_distraction": case "phone_detected": case "attention_drift": {
        if (!open || open.segStart === null) break;
        const d = open.distractions;
        if (e.type === "browser_distraction") {
          d.tabs++;
          const site = String(e.data.domain ?? "");
          if (site && !open.sites.includes(site) && open.sites.length < 5) open.sites.push(site);
        } else if (e.type === "phone_detected") d.phone++;
        else d.drift++;
        d.total++;
        break;
      }
    }
  }
  // Still open: running now, or it ran out without a closing event.
  if (open) {
    const o = open as (typeof blocks)[number];
    const running = !!live && (live.status === "active" || live.status === "break") && live.task === o.task && now < o.planEnd + RESUME_WINDOW;
    if (running) {
      if (o.segStart !== null) o.focusMinutes += Math.max(0, Math.min(now, o.planEnd) - o.segStart) / MIN;
      o.segStart = null;
    } else finish(Math.min(now, o.planEnd), "completed");
  }
  return blocks.filter((b) => !(b.outcome === "stopped" && b.focusMinutes < 1)).map(({ segStart, planEnd, onBreakSince, ...b }) => {
    void segStart; void planEnd; void onBreakSince;
    return { ...b, focusMinutes: Math.round(b.focusMinutes), focusPercent: focusPercent(b.activity) };
  }).reverse();
}

/** Stats in the viewer's time zone (offset in minutes, as from Date.getTimezoneOffset). */
export function buildStats(blocks: FocusBlock[], now = Date.now(), tzOffsetMinutes = 0): HistoryStats {
  const local = (iso: string | number) => new Date((typeof iso === "number" ? iso : Date.parse(iso)) - tzOffsetMinutes * MIN);
  const keyOf = (iso: string | number) => { const d = local(iso); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`; };
  const byDay = new Map<string, { minutes: number; blocks: number }>();
  for (const b of blocks) {
    const k = keyOf(b.startedAt);
    const v = byDay.get(k) ?? { minutes: 0, blocks: 0 };
    v.minutes += b.focusMinutes; v.blocks++;
    byDay.set(k, v);
  }
  const days: HistoryStats["days"] = [];
  for (let i = 6; i >= 0; i--) {
    const ms = now - i * 86400_000;
    const k = keyOf(ms);
    const d = local(ms);
    days.push({ date: k, label: i === 0 ? "Today" : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()], ...(byDay.get(k) ?? { minutes: 0, blocks: 0 }) });
  }
  // Streak: consecutive days with focus, counting back from today (or yesterday if today has none yet).
  let streakDays = 0;
  for (let i = byDay.has(keyOf(now)) ? 0 : 1; i < 400; i++) {
    if (byDay.has(keyOf(now - i * 86400_000))) streakDays++;
    else break;
  }
  const week = blocks.filter((b) => now - Date.parse(b.startedAt) < 7 * 86400_000);
  const finished = blocks.filter((b) => b.outcome !== "in_progress");
  const clean = finished.filter((b) => b.distractions.total === 0).length;
  const tasks = new Map<string, number>();
  for (const b of week) tasks.set(b.task, (tasks.get(b.task) ?? 0) + b.focusMinutes);
  return {
    weekMinutes: week.reduce((s, b) => s + b.focusMinutes, 0), weekBlocks: week.length,
    totalMinutes: blocks.reduce((s, b) => s + b.focusMinutes, 0), totalBlocks: blocks.length,
    streakDays,
    focusScore: finished.length ? Math.round((clean / finished.length) * 100) : null,
    completedRate: finished.length ? Math.round((finished.filter((b) => b.outcome === "completed").length / finished.length) * 100) : null,
    days,
    topTasks: [...tasks].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([task, minutes]) => ({ task, minutes })),
    today: summarize(blocks.filter((b) => keyOf(b.startedAt) === keyOf(now))),
    week: summarize(week),
  };
}
