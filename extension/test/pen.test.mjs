import { test } from "node:test";
import assert from "node:assert/strict";
import { CROP, findPen, penDetection, cropFor, toGray } from "../../web/public/vision/pen.js";
import { detectWriting, FrameMemory } from "../../web/public/vision/engine.js";

// A hand in crop pixels: wrist at bottom, pinch (thumb 4, index 8) up and to the left.
function handPx() {
  const h = Array.from({ length: 21 }, () => ({ x: 64, y: 80 }));
  const set = (i, x, y) => { h[i] = { x, y }; };
  set(0, 70, 100); set(1, 58, 94); set(2, 52, 86); set(3, 50, 78); set(4, 52, 70);
  set(5, 62, 74); set(6, 58, 68); set(7, 55, 66); set(8, 54, 70);
  set(9, 70, 72); set(10, 67, 66); set(11, 64, 64); set(12, 60, 68);
  set(13, 77, 74); set(14, 76, 70); set(15, 74, 70); set(16, 72, 74);
  set(17, 83, 78); set(18, 82, 75); set(19, 80, 75); set(20, 78, 78);
  return h;
}
function image(draw) {
  const g = new Float32Array(CROP * CROP).fill(200);
  if (draw) draw((x, y, v) => { if (x >= 0 && y >= 0 && x < CROP && y < CROP) g[Math.round(y) * CROP + Math.round(x)] = v; });
  return g;
}
// A dark 3 px stick through the pinch at (53,70), from the page (lower left) to past the knuckles (upper right).
function stick(px, { width = 3, v = 40, from = [30, 100], to = [90, 20] } = {}) {
  const [x0, y0] = from, [x1, y1] = to, len = Math.hypot(x1 - x0, y1 - y0);
  const ux = (x1 - x0) / len, uy = (y1 - y0) / len;
  for (let d = 0; d <= len; d += 0.5) for (let o = -width / 2; o <= width / 2; o += 0.5) px(x0 + ux * d - uy * o, y0 + uy * d + ux * o, v);
}

test("finds a pen sticking out of the pinch", () => {
  const pen = findPen(image((px) => stick(px, { from: [36, 92], to: [96, 12] })), handPx());
  assert.ok(pen, "pen expected");
  assert.ok(pen.score >= 0.6);
});

test("no stick, no pen", () => {
  assert.equal(findPen(image(), handPx()), null);
});

test("a plain edge (desk or notebook edge) is not a pen", () => {
  const g = image((px) => { for (let y = 0; y < CROP; y++) for (let x = 0; x < CROP; x++) if (x + y < 120) px(x, y, 60); });
  assert.equal(findPen(g, handPx()), null);
});

test("a thick object (a phone edge-on, an arm) is not a pen", () => {
  assert.equal(findPen(image((px) => stick(px, { width: 26, from: [36, 92], to: [96, 12] })), handPx()), null);
});

test("a stick that doesn't touch the hand is not a pen", () => {
  assert.equal(findPen(image((px) => stick(px, { from: [5, 5], to: [40, 5] })), handPx()), null);
});

test("pen detections come out in frame coordinates", () => {
  const crop = { sx: 100, sy: 200, side: 256 };
  const d = penDetection({ score: 0.9, a: { x: 0, y: 0 }, b: { x: 128, y: 128 } }, crop, 1280, 720);
  assert.equal(d.label, "pen");
  assert.ok(Math.abs(d.box.x - (100 / 1280 - 0.01)) < 1e-9);
  assert.ok(Math.abs(d.box.x + d.box.w - (356 / 1280 + 0.01)) < 1e-9);
});

test("cropFor stays inside the frame", () => {
  const hand = Array.from({ length: 21 }, (_, i) => ({ x: 0.98 - i * 0.002, y: 0.95 }));
  const c = cropFor(hand, 1280, 720);
  assert.ok(c.sx >= 0 && c.sx + c.side <= 1280 && c.sy >= 0 && c.sy + c.side <= 720);
});

test("toGray", () => {
  assert.equal(Math.round(toGray(new Uint8ClampedArray([255, 255, 255, 255]))[0]), 255);
});

test("a seen pen makes even a loose grip count as writing straight away", () => {
  // Loose grip: thumb and index apart a bit more than the strict tripod allows.
  const cx = 0.5, cy = 0.75, h = Array.from({ length: 21 }, () => ({ x: cx, y: cy }));
  const at = (i, dx, dy) => { h[i] = { x: cx + dx, y: cy + dy }; };
  at(0, 0, 0); at(9, 0, -0.1); at(4, -0.08, -0.14); at(8, -0.02, -0.17); at(12, 0.04, -0.17); at(16, 0.06, -0.16); at(20, 0.07, -0.13);
  const pen = { label: "pen", score: 0.8, box: { x: 0.42, y: 0.5, w: 0.1, h: 0.2 } };
  assert.equal(detectWriting([h], [], 0, new FrameMemory()).active, false);
  assert.equal(detectWriting([h], [pen], 0, new FrameMemory()).active, true);
});
