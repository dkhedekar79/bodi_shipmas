// Focus history: how raw events become blocks and dashboard stats.
import { describe, it, expect } from "vitest";
import { buildBlocks, buildStats, type HistoryEvent } from "@/lib/history";

const T0 = Date.parse("2026-12-10T09:00:00Z");
const MIN = 60_000;
const ev = (min: number, type: string, data: Record<string, unknown> = {}): HistoryEvent =>
  ({ type, data, occurred_at: new Date(T0 + min * MIN).toISOString(), session_id: "s1" });

describe("buildBlocks", () => {
  it("turns a start and completion into one completed block", () => {
    const [b] = buildBlocks([ev(0, "session_started", { task: "Biology", duration: 25 }), ev(25, "session_completed")], T0 + 60 * MIN);
    expect(b).toMatchObject({ task: "Biology", plannedMinutes: 25, focusMinutes: 25, outcome: "completed", breaks: 0 });
  });

  it("counts distractions and the sites drifted to", () => {
    const [b] = buildBlocks([
      ev(0, "session_started", { task: "Maths", duration: 30 }),
      ev(3, "browser_distraction", { domain: "youtube.com" }), ev(4, "browser_distraction", { domain: "youtube.com" }),
      ev(5, "phone_detected"), ev(6, "attention_drift"), ev(12, "session_stopped"),
    ], T0 + 60 * MIN);
    expect(b.outcome).toBe("stopped");
    expect(b.focusMinutes).toBe(12);
    expect(b.distractions).toEqual({ tabs: 2, phone: 1, drift: 1, total: 4 });
    expect(b.sites).toEqual(["youtube.com"]);
  });

  it("keeps a break and a same-task restart as one block, and doesn't count break time", () => {
    const blocks = buildBlocks([
      ev(0, "session_started", { task: "Essay", duration: 25 }), ev(20, "break_started", { duration: 5 }),
      ev(25, "session_started", { task: "Essay", duration: 25 }), ev(50, "session_completed"),
    ], T0 + 90 * MIN);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ breaks: 1, focusMinutes: 45, outcome: "completed" });
  });

  it("starts a new block for a different task and closes the old one", () => {
    const blocks = buildBlocks([
      ev(0, "session_started", { task: "Physics", duration: 25 }),
      ev(10, "session_started", { task: "Chemistry", duration: 25 }), ev(35, "session_completed"),
    ], T0 + 90 * MIN);
    expect(blocks.map((b) => [b.task, b.outcome, b.focusMinutes])).toEqual([["Chemistry", "completed", 25], ["Physics", "stopped", 10]]);
  });

  it("skips setup placeholders", () => {
    expect(buildBlocks([ev(0, "session_started", { task: "Setting up Bodi", duration: 5 }), ev(5, "session_completed")])).toEqual([]);
  });

  it("caps focus at the planned end when no closing event arrived", () => {
    const [b] = buildBlocks([ev(0, "session_started", { task: "Revision", duration: 25 })], T0 + 300 * MIN);
    expect(b).toMatchObject({ outcome: "completed", focusMinutes: 25 });
  });

  it("marks the live block in progress", () => {
    const [b] = buildBlocks([ev(0, "session_started", { task: "Revision", duration: 25 })], T0 + 10 * MIN, { status: "active", task: "Revision" });
    expect(b).toMatchObject({ outcome: "in_progress", endedAt: null, focusMinutes: 10 });
  });

  it("ignores distractions during a break", () => {
    const [b] = buildBlocks([
      ev(0, "session_started", { task: "Art", duration: 25 }), ev(10, "break_started", { duration: 5 }),
      ev(11, "browser_distraction", { domain: "tiktok.com" }), ev(12, "session_stopped"),
    ], T0 + 60 * MIN);
    expect(b.distractions.total).toBe(0);
  });
});

describe("buildStats", () => {
  const day = (d: number, task: string, minutes: number, extra: HistoryEvent[] = []) => [
    { type: "session_started", data: { task, duration: minutes }, occurred_at: new Date(T0 + d * 86400_000).toISOString() },
    ...extra,
    { type: "session_completed", data: {}, occurred_at: new Date(T0 + d * 86400_000 + minutes * MIN).toISOString() },
  ];
  const now = T0 + 2 * 86400_000 + 120 * MIN;

  it("computes week totals, streak, focus score and a 7-day series", () => {
    const blocks = buildBlocks([
      ...day(0, "Maths", 25), ...day(1, "Maths", 45),
      ...day(2, "Essay", 30, [{ type: "phone_detected", data: {}, occurred_at: new Date(T0 + 2 * 86400_000 + 5 * MIN).toISOString() }]),
    ], now);
    const s = buildStats(blocks, now, 0);
    expect(s.weekMinutes).toBe(100);
    expect(s.weekBlocks).toBe(3);
    expect(s.streakDays).toBe(3);
    expect(s.focusScore).toBe(67);
    expect(s.completedRate).toBe(100);
    expect(s.days).toHaveLength(7);
    expect(s.days.at(-1)).toMatchObject({ label: "Today", minutes: 30, blocks: 1 });
    expect(s.topTasks[0]).toEqual({ task: "Maths", minutes: 70 });
  });

  it("keeps a streak alive when today has no session yet, and breaks it on a gap", () => {
    const blocks = buildBlocks([...day(-3, "A", 25), ...day(0, "A", 25), ...day(1, "A", 25)], now);
    expect(buildStats(blocks, now, 0).streakDays).toBe(2);
  });

  it("buckets days in the viewer's time zone", () => {
    // 23:30 UTC is already tomorrow in UTC+1 (offset -60).
    const late = Date.parse("2026-12-10T23:30:00Z");
    const blocks = buildBlocks([{ type: "session_started", data: { task: "Late", duration: 25 }, occurred_at: new Date(late).toISOString() },
      { type: "session_completed", data: {}, occurred_at: new Date(late + 25 * MIN).toISOString() }], late + 60 * MIN);
    expect(buildStats(blocks, late + 60 * MIN, -60).days.at(-1)!.date).toBe("2026-12-11");
    expect(buildStats(blocks, late + 60 * MIN, -60).days.at(-1)!.minutes).toBe(25);
  });

  it("returns empty stats with no history", () => {
    const s = buildStats([], now);
    expect(s).toMatchObject({ weekMinutes: 0, streakDays: 0, focusScore: null, completedRate: null, topTasks: [] });
  });
});

describe("accidental starts", () => {
  it("drops a block stopped within a minute", () => {
    expect(buildBlocks([ev(0, "session_started", { task: "Oops", duration: 25 }), { ...ev(0, "session_stopped"), occurred_at: new Date(T0 + 20_000).toISOString() }], T0 + 5 * MIN)).toEqual([]);
  });
});

describe("measured activity", () => {
  it("adds up working, distracted, idle and away time into a focus percentage", () => {
    const blocks = buildBlocks([
      ev(0, "session_started", { task: "Essay", duration: 25 }),
      ev(5, "activity", { working: 240, distracted: 0, idle: 60, away: 0 }),
      ev(10, "activity", { working: 180, distracted: 120, idle: 0, away: 0 }),
      ev(25, "session_completed"),
      // A last report that lands just after the block ended still counts for it.
      ev(26, "activity", { working: 0, distracted: 0, idle: 0, away: 600 }),
    ], T0 + 60 * MIN);
    expect(blocks[0].activity).toEqual({ working: 420, distracted: 120, idle: 60, away: 600 });
    expect(blocks[0].focusPercent).toBe(35);
  });

  it("leaves timer-only sessions unmeasured", () => {
    const blocks = buildBlocks([ev(0, "session_started", { task: "Read", duration: 25 }), ev(25, "session_completed")], T0 + 60 * MIN);
    expect(blocks[0].activity).toBeNull();
    expect(blocks[0].focusPercent).toBeNull();
    const stats = buildStats(blocks, T0 + 60 * MIN);
    expect(stats.today.focusPercent).toBeNull();
  });

  it("ignores activity outside any session and sums today's", () => {
    const blocks = buildBlocks([
      ev(0, "activity", { working: 300 }),
      ev(1, "session_started", { task: "Maths", duration: 30 }),
      ev(10, "activity", { working: 540, idle: 60 }),
      ev(31, "session_completed"),
      ev(60, "activity", { working: 300 }),
    ], T0 + 90 * MIN);
    const stats = buildStats(blocks, T0 + 90 * MIN);
    expect(stats.today.activity).toEqual({ working: 540, distracted: 0, idle: 60, away: 0 });
    expect(stats.today.focusPercent).toBe(90);
    expect(stats.today.workingMinutes).toBe(9);
  });
});
