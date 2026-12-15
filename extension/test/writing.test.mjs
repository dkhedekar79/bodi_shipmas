import { test } from "node:test";
import assert from "node:assert/strict";
import { CalibrationRecorder } from "../../web/public/vision/attention.js";
import { analyzeFrame, FrameMemory, DEFAULT_SETTINGS, penGrip, detectWriting } from "../../web/public/vision/engine.js";

const S = { ...DEFAULT_SETTINGS };

// 21 hand landmarks around a wrist at (cx, cy). size ≈ 0.1 (wrist → middle knuckle).
function hand({ cx = 0.5, cy = 0.75, grip = "pen" } = {}) {
  const lm = Array.from({ length: 21 }, () => ({ x: cx, y: cy }));
  const at = (i, dx, dy) => { lm[i] = { x: cx + dx, y: cy + dy }; };
  at(0, 0, 0); at(5, -0.03, -0.09); at(9, 0, -0.1); at(13, 0.03, -0.09); at(17, 0.05, -0.08);
  if (grip === "pen") {
    at(4, -0.05, -0.14); at(8, -0.04, -0.15); at(12, -0.02, -0.13); // tripod: tips together
    at(16, 0.03, -0.07); at(20, 0.04, -0.05); // ring and pinky curled
  } else {
    // Holding a phone: thumb across the screen, fingers wrapped round the back.
    at(4, -0.09, -0.18); at(8, 0.02, -0.2); at(12, 0.05, -0.2); at(16, 0.07, -0.18); at(20, 0.08, -0.15);
  }
  return lm;
}

const m = (o = {}) => ({ pitch: 0, yaw: 0, gazeV: 0, gazeH: 0, blink: 0.05, faceY: 0.4, size: 0.3, ...o });
function zone() {
  const r = new CalibrationRecorder();
  for (const [t, p, g] of [["camera", 0, 0], ["center", 2, 0.1], ["tl", -4, -0.2], ["br", 6, 0.25], ["bc", 7, 0.3]]) for (let i = 0; i < 5; i++) r.add(m({ pitch: p, gazeV: g }), t);
  return r.build();
}
const lookingDown = m({ pitch: 30, gazeV: 0.8, faceY: 0.55 });

test("penGrip spots a tripod grip and rejects a phone grip", () => {
  assert.ok(penGrip(hand()));
  assert.equal(penGrip(hand({ grip: "phone" })), null);
  assert.equal(penGrip(null), null);
});

test("writing needs the grip on a couple of frames, low in the frame, then holds briefly", () => {
  const mem = new FrameMemory();
  assert.equal(detectWriting([hand()], [], 0, mem).active, false);
  assert.equal(detectWriting([hand()], [], 200, mem).active, true);
  assert.equal(detectWriting([], [], 3000, mem).active, true);
  assert.equal(detectWriting([], [], 5000, mem).active, false);
  const high = new FrameMemory();
  detectWriting([hand({ cy: 0.3 })], [], 0, high);
  assert.equal(detectWriting([hand({ cy: 0.3 })], [], 200, high).active, false);
});

test("a notebook under the pen confirms writing on the first frame", () => {
  const book = { label: "book", score: 0.6, box: { x: 0.3, y: 0.55, w: 0.4, h: 0.4 } };
  assert.equal(detectWriting([hand()], [book], 0, new FrameMemory()).active, true);
});

test("looking down while writing is not a distraction", () => {
  const z = zone(), mem = new FrameMemory();
  assert.equal(analyzeFrame({ face: lookingDown, zone: z, t: 0 }, S, new FrameMemory()).engaged, true);
  let r;
  for (let t = 0; t <= 400; t += 200) r = analyzeFrame({ face: lookingDown, zone: z, hands: [hand()], t }, S, mem);
  assert.equal(r.engaged, false);
  assert.equal(r.writing, true);
  assert.equal(r.attention.status, "writing");
  // Face lost as the head drops further over the page: still writing.
  r = analyzeFrame({ face: null, zone: z, hands: [], t: 1500 }, S, mem);
  assert.equal(r.engaged, false);
});

test("an iPad under the pen is a writing surface, not a phone", () => {
  const z = zone(), mem = new FrameMemory();
  const ipad = { label: "cell phone", score: 0.8, box: { x: 0.3, y: 0.55, w: 0.35, h: 0.4 } };
  let r;
  for (let t = 0; t <= 400; t += 200) r = analyzeFrame({ objects: [ipad], face: lookingDown, zone: z, hands: [hand()], t }, S, mem);
  assert.equal(r.phone, null);
  assert.equal(r.engaged, false);
});

test("a phone held in the other hand still counts while writing", () => {
  const z = zone(), mem = new FrameMemory();
  const phone = { label: "cell phone", score: 0.8, box: { x: 0.12, y: 0.45, w: 0.1, h: 0.18 } };
  let r;
  for (let t = 0; t <= 400; t += 200) r = analyzeFrame({ objects: [phone], face: lookingDown, zone: z, hands: [hand(), hand({ cx: 0.17, cy: 0.7, grip: "phone" })], t }, S, mem);
  assert.equal(r.kind, "phone");
  assert.equal(r.engaged, true);
});

test("holding a phone low is not mistaken for writing", () => {
  const z = zone(), mem = new FrameMemory();
  let r;
  for (let t = 0; t <= 400; t += 200) r = analyzeFrame({ face: lookingDown, zone: z, hands: [hand({ grip: "phone" })], t }, S, mem);
  assert.equal(r.writing, false);
  assert.equal(r.engaged, true);
});
