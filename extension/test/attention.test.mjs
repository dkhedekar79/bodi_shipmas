import { test } from "node:test";
import assert from "node:assert/strict";
import { CalibrationRecorder, scoreAttention, provisionalZone, faceMetrics } from "../../web/public/vision/attention.js";
import { analyzeFrame, FrameMemory, DEFAULT_SETTINGS } from "../../web/public/vision/engine.js";

const m = (o = {}) => ({ pitch: 0, yaw: 0, gazeV: 0, gazeH: 0, blink: 0.05, faceY: 0.4, size: 0.35, ...o });

function zone() {
  const c = new CalibrationRecorder();
  const targets = { camera: [0, 0, -0.1], center: [2, 0, 0.05], tl: [-3, -10, -0.15], tr: [-3, 10, -0.15], bl: [6, -10, 0.25], br: [6, 10, 0.25] };
  for (const [t, [pitch, yaw, gazeV]] of Object.entries(targets)) for (let i = 0; i < 6; i++) c.add(m({ pitch: pitch + (i % 2), yaw, gazeV }), t);
  return c.build();
}

test("calibration builds a zone around the screen with margins", () => {
  const z = zone();
  assert.ok(z);
  assert.ok(z.pitch.max >= 13 && z.pitch.max <= 14);
  assert.ok(z.gazeV.max > 0.4);
  assert.equal(new CalibrationRecorder().build(), null);
});

test("looking at the screen, including its bottom edge, is focused", () => {
  const z = zone();
  for (const f of [m(), m({ pitch: 6, gazeV: 0.25 }), m({ yaw: 10, pitch: -3 })]) assert.equal(scoreAttention(f, z).status, "focused");
});

test("head and eyes beyond the calibrated edge trigger a drift check-in without a phone", () => {
  const r = scoreAttention(m({ pitch: 30, gazeV: 0.8, faceY: 0.55 }), zone());
  assert.equal(r.kind, "drift");
  assert.ok(r.score >= 0.6);
});

test("only eyes down (reading notes) is 'down', not a phone", () => {
  const r = scoreAttention(m({ pitch: 8, gazeV: 0.7 }), zone(), null, false, 1);
  assert.equal(r.status, "down");
  assert.ok(r.score < 0.6);
});

test("only head down is 'down', not a phone", () => {
  const r = scoreAttention(m({ pitch: 26, gazeV: 0.1 }), zone(), null, false, 1);
  assert.equal(r.status, "down");
  assert.ok(r.score < 0.6);
});

test("a detected phone boosts a mild look-down over the line", () => {
  const z = zone();
  assert.ok(scoreAttention(m({ pitch: 18, gazeV: 0.3 }), z, null, false, 1).score < 0.6);
  assert.ok(scoreAttention(m({ pitch: 21, gazeV: 0.3 }), z, { score: 0.6, held: false }, false, 1).score >= 0.6);
});

test("face lost while the neck drops (pose) with a phone = phone", () => {
  assert.equal(scoreAttention(null, zone(), { score: 0.5, held: true }, true).status, "phone");
  assert.equal(scoreAttention(null, zone(), null, false).status, "away");
});

test("turning away is 'away'", () => {
  assert.equal(scoreAttention(m({ yaw: 45 }), zone()).status, "away");
});

test("provisional zone needs samples, then is generous", () => {
  assert.equal(provisionalZone([m()]), null);
  const z = provisionalZone(Array.from({ length: 12 }, () => m()));
  assert.equal(scoreAttention(m({ pitch: 10, gazeV: 0.2 }), z).status, "focused");
});

test("faceMetrics reads pitch sign from depth: chin back = head down", () => {
  const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  lm[10] = { x: 0.5, y: 0.3, z: -0.03 }; lm[152] = { x: 0.5, y: 0.6, z: 0.05 };
  lm[234] = { x: 0.4, y: 0.45, z: 0 }; lm[454] = { x: 0.6, y: 0.45, z: 0 };
  const f = faceMetrics(lm, [{ categoryName: "eyeLookDownLeft", score: 0.6 }, { categoryName: "eyeLookDownRight", score: 0.6 }]);
  assert.ok(f.pitch > 10);
  assert.ok(Math.abs(f.yaw) < 1);
  assert.ok(Math.abs(f.gazeV - 0.6) < 1e-9);
});

test("analyzeFrame uses face attention when available", () => {
  const z = zone();
  const r = analyzeFrame({ objects: [], face: m({ pitch: 30, gazeV: 0.8 }), zone: z, t: 0 }, DEFAULT_SETTINGS, new FrameMemory());
  assert.equal(r.engaged, true);
  assert.equal(r.kind, "drift");
});


test("moderate combined look-down exceeds the calibrated boundary", () => {
  const z = zone();
  assert.equal(scoreAttention(m({ pitch: z.pitch.max + 4, gazeV: z.gazeV.max + 0.09 }), z).kind, "drift");
});

test("turning or looking to the side is never a distraction", () => {
  const z = zone();
  for (const sens of [1, 2, 3]) {
    assert.equal(scoreAttention(m({ yaw: z.yaw.max + 45 }), z, null, false, sens).kind, null);
    assert.equal(scoreAttention(m({ gazeH: 0.9 }), z, null, false, sens).kind, null);
  }
  assert.equal(scoreAttention(null, z).kind, null, "face out of frame is not a trigger");
});

test("before calibration a deep look down still counts; a small one doesn't", () => {
  const z = provisionalZone(Array.from({ length: 12 }, () => m()));
  assert.equal(scoreAttention(m({ pitch: z.pitch.max + 12, gazeV: z.gazeV.max + 0.15 }), z).kind, "drift");
  assert.equal(scoreAttention(m({ pitch: z.pitch.max + 2 }), z).kind, null);
});

test("face lost with the neck bent counts as looking down", () => {
  assert.equal(scoreAttention(null, null, null, true, 1).kind, "drift");
  assert.equal(scoreAttention(null, null, null, false, 1).kind, null);
});

test("strict (default): phone or head/neck down counts, sideways does not", () => {
  const z = zone();
  assert.equal(scoreAttention(m({ pitch: z.pitch.max + 4 }), z).kind, "drift");
  assert.equal(scoreAttention(m({ pitch: z.pitch.max + 2, gazeV: z.gazeV.max + 0.1 }), z).kind, "drift");
  assert.equal(scoreAttention(m(), z, null, true).kind, "drift");
  assert.equal(scoreAttention(null, z, null, true).kind, "drift");
  assert.equal(scoreAttention(m({ gazeV: z.gazeV.max + 0.08 }), z).kind, null, "eyes down alone is just reading");
  assert.equal(scoreAttention(m({ yaw: z.yaw.max + 20 }), z).kind, null);
  assert.equal(scoreAttention(m(), z, { score: 0.5, held: false }).kind, "phone");
  assert.equal(scoreAttention(m(), z).kind, null);
});

