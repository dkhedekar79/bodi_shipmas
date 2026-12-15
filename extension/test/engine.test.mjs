import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeFrame, DistractionMachine, FrameMemory, STATES, DEFAULT_SETTINGS, sanitizeSettings, normaliseDetection, nearBox } from "../../web/public/vision/engine.js";

const S = { ...DEFAULT_SETTINGS, sustainSeconds: 5, cooldownSeconds: 120 };
const phoneAt = (x, y, score = 0.8) => ({ label: "cell phone", score, box: { x, y, w: 0.12, h: 0.2 } });

// A minimal upright pose: nose well above shoulders, wrists low.
function pose({ noseY = 0.3, wrist = { x: 0.2, y: 0.95 } } = {}) {
  const lm = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  lm[0] = { x: 0.5, y: noseY, visibility: 0.99 };
  lm[7] = { x: 0.45, y: noseY - 0.01, visibility: 0.9 };
  lm[8] = { x: 0.55, y: noseY - 0.01, visibility: 0.9 };
  lm[11] = { x: 0.35, y: 0.6, visibility: 0.99 };
  lm[12] = { x: 0.65, y: 0.6, visibility: 0.99 };
  lm[15] = { ...wrist, visibility: 0.9 };
  return lm;
}

test("normaliseDetection converts pixel boxes", () => {
  const d = normaliseDetection({ categories: [{ categoryName: "cell phone", score: 0.9 }], boundingBox: { originX: 64, originY: 48, width: 128, height: 96 } }, 640, 480);
  assert.deepEqual(d.box, { x: 0.1, y: 0.1, w: 0.2, h: 0.2 });
  assert.equal(d.label, "cell phone");
});

test("nearBox pads the box", () => {
  const box = { x: 0.4, y: 0.4, w: 0.1, h: 0.1 };
  assert.ok(nearBox([{ x: 0.52, y: 0.45 }], box));
  assert.ok(!nearBox([{ x: 0.9, y: 0.9 }], box));
});

test("no phone means no engagement, even when looking down", () => {
  const mem = new FrameMemory();
  for (let i = 0; i < 12; i++) analyzeFrame({ objects: [], pose: pose(), t: i * 200 }, S, mem);
  const r = analyzeFrame({ objects: [], pose: pose({ noseY: 0.58 }), t: 3000 }, S, mem);
  assert.equal(r.headDown, true);
  assert.equal(r.engaged, false);
});

test("low-confidence phone is ignored", () => {
  const r = analyzeFrame({ objects: [phoneAt(0.4, 0.7, 0.4)], pose: pose(), t: 0 }, S, new FrameMemory());
  assert.equal(r.phone, null);
});

test("phone near a hand counts as held engagement", () => {
  const r = analyzeFrame({ objects: [phoneAt(0.15, 0.8)], pose: pose({ wrist: { x: 0.2, y: 0.9 } }), t: 0 }, S, new FrameMemory());
  assert.equal(r.held, true);
  assert.equal(r.engaged, true);
});

test("hand landmarker points also count", () => {
  const hand = Array.from({ length: 21 }, () => ({ x: 0.46, y: 0.5 }));
  const r = analyzeFrame({ objects: [phoneAt(0.4, 0.45)], pose: null, hands: [hand], t: 0 }, S, new FrameMemory());
  assert.equal(r.held, true);
  assert.equal(r.engaged, true);
});

test("phone on the desk, upright user, not held: not engaged; becomes stationary", () => {
  const mem = new FrameMemory();
  let r;
  for (let t = 0; t <= 4000; t += 200) r = analyzeFrame({ objects: [phoneAt(0.8, 0.3)], pose: pose(), t }, S, mem);
  assert.equal(r.engaged, false);
  assert.equal(r.stationary, true);
});

test("head down toward a moving phone is engaged; stationary phone is not", () => {
  const mem = new FrameMemory();
  for (let i = 0; i < 12; i++) analyzeFrame({ objects: [], pose: pose(), t: i * 200 }, S, mem);
  const moving = analyzeFrame({ objects: [phoneAt(0.7, 0.3)], pose: pose({ noseY: 0.58 }), t: 3000 }, S, mem);
  assert.equal(moving.engaged, true);
  let r;
  for (let t = 3200; t <= 7000; t += 200) r = analyzeFrame({ objects: [phoneAt(0.7, 0.3)], pose: pose({ noseY: 0.58 }), t }, S, mem);
  assert.equal(r.stationary, true);
  assert.equal(r.engaged, false);
});

test("sanitizeSettings clamps and coerces", () => {
  const s = sanitizeSettings({ confidence: "2", fps: 0, notify: "false", cooldownSeconds: "60" });
  assert.equal(s.confidence, 0.95);
  assert.equal(s.fps, 1);
  assert.equal(s.notify, false);
  assert.equal(s.cooldownSeconds, 60);
});

const ON = { engaged: true, confidence: 0.8, reason: "held" };
const OFF = { engaged: false, confidence: 0, reason: "none" };

test("state machine: persists to trigger once, then cools down", () => {
  const m = new DistractionMachine(S);
  const states = [];
  m.on((e) => e.type === "state" && states.push(e.state));
  m.start(0);
  let fired = [];
  for (let t = 0; t <= 6000; t += 200) { const p = m.update(ON, t); if (p) fired.push(p); }
  assert.equal(fired.length, 1);
  assert.equal(fired[0].duration, 5);
  assert.equal(fired[0].confidence, 0.8);
  m.update(ON, 8100);
  assert.equal(m.state, STATES.COOLDOWN);
  // No duplicates during cooldown
  for (let t = 8200; t < 120_000; t += 1000) assert.equal(m.update(ON, t), null);
  m.update(ON, 125_100);
  assert.equal(m.state, STATES.MONITORING);
  assert.deepEqual(states.slice(0, 4), [STATES.MONITORING, STATES.POSSIBLE, STATES.DETECTED, STATES.COOLDOWN]);
});

test("state machine: signal lost before threshold resets the timer", () => {
  const m = new DistractionMachine(S);
  m.start(0);
  for (let t = 0; t <= 4000; t += 200) m.update(ON, t);
  m.update(OFF, 5000); // > dropoutMs since last seen
  assert.equal(m.state, STATES.MONITORING);
  // A fresh 5 s is needed again
  for (let t = 5200; t < 10_000; t += 200) assert.equal(m.update(ON, t), null);
  assert.ok(m.update(ON, 10_200));
});

test("state machine: brief dropouts are tolerated", () => {
  const m = new DistractionMachine(S);
  m.start(0);
  let fired = null;
  for (let t = 0; t <= 5200; t += 200) fired = m.update(t % 1000 === 400 ? OFF : ON, t) || fired;
  assert.ok(fired);
});

test("pause resets and resume does not skip an active cooldown", () => {
  const m = new DistractionMachine(S);
  m.start(0);
  for (let t = 0; t <= 3000; t += 200) m.update(ON, t);
  m.pause();
  assert.equal(m.state, STATES.PAUSED);
  assert.equal(m.update(ON, 3200), null);
  m.resume(4000);
  assert.equal(m.state, STATES.MONITORING);
  for (let t = 4000; t <= 9000; t += 200) m.update(ON, t);
  m.pause();
  m.resume(20_000);
  assert.equal(m.state, STATES.COOLDOWN);
});

test("fail moves to error and start recovers", () => {
  const m = new DistractionMachine(S);
  m.start(0);
  m.fail("camera disconnected");
  assert.equal(m.state, STATES.ERROR);
  assert.equal(m.error, "camera disconnected");
  m.start(1000);
  assert.equal(m.state, STATES.MONITORING);
});

test("sustained calibrated drift can nudge with no phone detection", () => {
  const machine = new DistractionMachine({ ...S, sensitivity: 1 });
  const drift = { engaged: true, kind: "drift", confidence: 0.73 };
  machine.start(0);
  for (let t = 0; t < 7000; t += 200) assert.equal(machine.update(drift, t), null);
  const trigger = machine.update(drift, 7000);
  assert.equal(trigger?.kind, "drift");
  assert.equal(trigger?.duration, 7);
});

test("a frame gap or change from phone to look-away restarts the timer", () => {
  const machine = new DistractionMachine({ ...S, sensitivity: 1 });
  const drift = { engaged: true, kind: "drift", confidence: 0.73 };
  machine.start(0);
  machine.update({ ...drift, kind: "phone" }, 0);
  machine.update(drift, 200);
  assert.equal(machine.update(drift, 9000), null);
  assert.equal(machine.since, 9000);
  assert.equal(machine.update({ engaged: false }, 10000), null);
});

test("phone and drift frames in one look-down keep the timer running", () => {
  const mach = new DistractionMachine({ ...S, sustainSeconds: 5 });
  mach.start(0);
  let fired = null;
  mach.on((e) => { if (e.type === "trigger") fired = e; });
  for (let t = 0; t <= 9000; t += 250) mach.update({ engaged: true, confidence: 0.7, kind: (t / 250) % 3 ? "drift" : "phone", reason: "x" }, t);
  assert.ok(fired, "should trigger");
  assert.equal(fired.kind, "phone");
});

test("default settings nudge after about 2 seconds", () => {
  const mach = new DistractionMachine(DEFAULT_SETTINGS);
  mach.start(0);
  let at = null;
  mach.on((e) => { if (e.type === "trigger") at = e.at; });
  for (let t = 0; t <= 5000; t += 125) mach.update({ engaged: true, confidence: 0.7, kind: "drift", reason: "x" }, t);
  assert.ok(at !== null && at <= 2250, `fired at ${at}`);
});
