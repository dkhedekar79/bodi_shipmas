import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, advance, takeReport, IDLE_SECONDS } from "../lib/activity.js";

const S = 1000;

test("classify: working, idle, away, distracted and Vision overrides", () => {
  const now = 1_000_000;
  assert.equal(classify({ focusing: false, idleState: "active", now }), null);
  assert.equal(classify({ focusing: true, idleState: "active", now }), "working");
  assert.equal(classify({ focusing: true, idleState: "idle", now }), "idle");
  assert.equal(classify({ focusing: true, idleState: "locked", now }), "away");
  assert.equal(classify({ focusing: true, idleState: "active", onBlockedPage: true, now }), "distracted");
  assert.equal(classify({ focusing: true, idleState: "active", visionDistractedAt: now - 30 * S, now }), "distracted");
  assert.equal(classify({ focusing: true, idleState: "active", visionDistractedAt: now - 90 * S, now }), "working");
  // Reading without touching the keyboard, and Vision sees them looking at the screen.
  assert.equal(classify({ focusing: true, idleState: "idle", visionLookingAt: now - 5 * S, now }), "working");
});

test("advance credits time to the previous kind and backdates idle", () => {
  let m = advance(null, "working", 0, "s1");
  m = advance(m, "working", 300 * S, "s1");
  assert.equal(m.acc.working, 300 * S);
  // Chrome says idle after 90 s without input: those 90 s were idle, not working.
  m = advance(m, "idle", 400 * S, "s1");
  assert.equal(m.acc.working, (400 - IDLE_SECONDS) * S);
  assert.equal(m.acc.idle, IDLE_SECONDS * S);
  m = advance(m, "distracted", 460 * S, "s1");
  assert.equal(m.acc.idle, (IDLE_SECONDS + 60) * S);
  // A new session starts a fresh meter.
  const n = advance(m, "working", 500 * S, "s2");
  assert.equal(n.acc.working + n.acc.idle + n.acc.distracted, 0);
});

test("advance caps a long gap such as a sleeping laptop", () => {
  let m = advance(null, "working", 0, "s1");
  m = advance(m, "working", 3 * 3600 * S, "s1");
  assert.equal(m.acc.working, 600 * S);
});

test("takeReport sends whole seconds and keeps the remainder", () => {
  let m = advance(null, "working", 0, "s1");
  m = advance(m, "working", 61_500, "s1");
  const { meter, report } = takeReport(m);
  assert.deepEqual(report, { working: 61, distracted: 0, idle: 0, away: 0 });
  assert.equal(meter.acc.working, 500);
  assert.equal(takeReport(meter).report, null);
});
