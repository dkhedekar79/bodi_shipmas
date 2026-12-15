import { expect, it } from "vitest";
import { memberBlocks, memberStats, periodStart, SCORE_WEIGHTS } from "@/lib/challenge-score";
import type { HistoryEvent } from "@/lib/history";

const now = Date.parse("2026-12-15T18:00:00Z");
const at = (minsAgo: number) => new Date(now - minsAgo * 60_000).toISOString();
const ev = (type: string, minsAgo: number, data: Record<string, unknown> = {}): HistoryEvent => ({ type, data, occurred_at: at(minsAgo), session_id: "s1" });

it("scores zero with no focus and explains the missing parts", () => {
  const s = memberStats([], now - 7 * 86400_000, now);
  expect(s.score).toBe(0);
  expect(s.components.find(c => c.key === "quality")?.ratio).toBeNull();
  expect(s.daily).toHaveLength(7);
});

it("blends measured focus %, time, follow-through, distractions and consistency into points that sum to the score", () => {
  const events: HistoryEvent[] = [
    // Yesterday: 60 min completed, measured 50 working / 10 distracted, 2 distractions.
    ev("session_started", 24 * 60 + 60, { task: "Essay", duration: 60 }),
    ev("activity", 24 * 60 + 30, { working: 1500, distracted: 300 }),
    ev("activity", 24 * 60 + 1, { working: 1500, distracted: 300 }),
    ev("browser_distraction", 24 * 60 + 40, { domain: "youtube.com" }),
    ev("phone_detected", 24 * 60 + 20),
    ev("session_completed", 24 * 60),
    // Today: 30 min, stopped after 20.
    ev("session_started", 60, { task: "Maths", duration: 30 }),
    ev("session_stopped", 40),
  ];
  const blocks = memberBlocks(events, false, now);
  const s = memberStats(blocks, periodStart("week", undefined, now), now);
  expect(s.sessions).toBe(2);
  expect(s.completed).toBe(1);
  expect(s.focusPercent).toBe(83);
  expect(s.creditedMinutes).toBe(50 + 20);
  expect(s.distractions).toMatchObject({ tabs: 1, phone: 1, total: 2 });
  expect(s.streakDays).toBe(2);
  expect(s.activeDays).toBe(2);
  const sum = s.components.reduce((t, c) => t + c.points, 0);
  expect(Math.abs(sum - s.score)).toBeLessThanOrEqual(1);
  expect(s.components.every(c => c.ratio !== null)).toBe(true);
  expect(s.components.find(c => c.key === "followThrough")?.ratio).toBe(0.5);
  expect(s.score).toBeGreaterThan(0);
  expect(s.score).toBeLessThan(100);
});

it("counts parts it can't measure at a neutral 50%", () => {
  const events = [ev("session_started", 30, { task: "Read", duration: 25 }), ev("session_completed", 5)];
  const s = memberStats(memberBlocks(events, false, now), periodStart("week", undefined, now), now);
  const quality = s.components.find(c => c.key === "quality")!;
  expect(quality.ratio).toBeNull();
  expect(quality.points).toBe(SCORE_WEIGHTS.quality / 2);
  expect(s.components.find(c => c.key === "control")!.ratio).toBeNull();
  expect(s.components.find(c => c.key === "followThrough")!.points).toBe(SCORE_WEIGHTS.followThrough);
});

it("starts the since-joining period at the join date, capped at 30 days", () => {
  expect(periodStart("joined", at(60), now)).toBe(Date.parse(at(60)));
  expect(periodStart("joined", "2020-01-01T00:00:00Z", now)).toBe(now - 30 * 86400_000);
  expect(periodStart("week", at(60), now)).toBe(now - 7 * 86400_000);
});
