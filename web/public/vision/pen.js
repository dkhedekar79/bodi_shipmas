// Bodi Vision pen finder. The phone detector's label set (COCO) has no "pen", so this adds one:
// a thin, straight stick that runs through the pinch between thumb and index and sticks out of
// the hand. It looks only at a small grayscale crop around a hand that's already been found.
// Pure functions on plain arrays, so it's unit-tested in Node. Nothing is stored.

export const CROP = 128; // crop side in pixels; every hand is scaled to this

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Square crop (frame pixels) around a hand's landmarks, kept inside the frame. */
export function cropFor(hand, frameW, frameH) {
  const xs = hand.map((p) => p.x * frameW), ys = hand.map((p) => p.y * frameH);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const side = Math.min(frameW, frameH, Math.max(x1 - x0, y1 - y0, 24) * 2);
  const sx = Math.max(0, Math.min(frameW - side, (x0 + x1) / 2 - side / 2));
  const sy = Math.max(0, Math.min(frameH - side, (y0 + y1) / 2 - side / 2));
  return { sx, sy, side };
}

/** RGBA bytes → luminance. */
export function toGray(rgba) {
  const g = new Float32Array(rgba.length / 4);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  return g;
}

function hull(pts) {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo.at(-2), lo.at(-1), q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (hi.length >= 2 && cross(hi.at(-2), hi.at(-1), q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}
function inside(poly, q) {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) r = !r;
  }
  return r;
}

/**
 * Find a pen in a CROP×CROP grayscale image.
 * handPx: the 21 hand landmarks in crop pixels.
 * Returns { score 0..1, a, b } (segment ends in crop pixels) or null.
 */
export function findPen(gray, handPx, n = CROP) {
  const tip = mid(handPx[4], handPx[8]);
  const size = dist(handPx[0], handPx[9]);
  if (size < 8) return null;
  const c = handPx.reduce((s, p) => ({ x: s.x + p.x / 21, y: s.y + p.y / 21 }), { x: 0, y: 0 });
  const poly = hull(handPx).map((p) => ({ x: c.x + (p.x - c.x) * 1.08, y: c.y + (p.y - c.y) * 1.08 }));
  const px = (x, y) => gray[Math.round(y) * n + Math.round(x)];
  const ok = (x, y) => x >= 1 && y >= 1 && x < n - 1 && y < n - 1;
  const maxW = Math.max(3, Math.round(size * 0.14));
  const T = 16;

  // A thin band across the line: darker (or lighter) than both sides, and narrow.
  const thinAt = (x, y, nx, ny) => {
    const at = (o) => { const X = x + nx * o, Y = y + ny * o; return ok(X, Y) ? px(X, Y) : null; };
    for (let w = 2; w <= maxW; w++) {
      const h = w / 2;
      let cs = 0, cn = 0;
      for (let o = -h + 0.5; o <= h - 0.5; o += 1) { const v = at(o); if (v !== null) { cs += v; cn++; } }
      const l = [at(-h - 1), at(-h - 2)], r = [at(h + 1), at(h + 2)];
      if (!cn || l.includes(null) || r.includes(null)) continue;
      const m = cs / cn, dl = m - (l[0] + l[1]) / 2, dr = m - (r[0] + r[1]) / 2;
      if (Math.sign(dl) === Math.sign(dr) && Math.min(Math.abs(dl), Math.abs(dr)) >= T) return true;
    }
    return false;
  };

  // Walk out from the pinch; count the stick's length once it leaves the hand.
  const walk = (ux, uy) => {
    const reach = size * 1.6, step = 1.5;
    let exitAt = null, run = 0, gap = 0, end = tip;
    for (let d = 2; d <= reach; d += step) {
      const x = tip.x + ux * d, y = tip.y + uy * d;
      if (!ok(x, y)) break;
      if (exitAt === null) { if (inside(poly, { x, y })) continue; exitAt = d; }
      if (thinAt(x, y, -uy, ux)) { run += step + gap; gap = 0; end = { x, y }; }
      else if (run === 0 && d - exitAt > size * 0.25) break; // must emerge right at the hand's edge
      else if (run > 0 && (gap += step) > 4.5) break;
    }
    return { run, end };
  };

  let best = null;
  for (let deg = 0; deg < 180; deg += 5) {
    const t = (deg * Math.PI) / 180, ux = Math.cos(t), uy = Math.sin(t);
    const f = walk(ux, uy), g = walk(-ux, -uy);
    const score = Math.min(1, (f.run + g.run) / (size * 0.6));
    if (!best || score > best.score) best = { score, a: g.run ? g.end : tip, b: f.run ? f.end : tip };
  }
  return best && best.score >= 0.6 ? best : null;
}

/** Pen as a detection in normalised frame coords, like the object detector's output. */
export function penDetection(pen, crop, frameW, frameH) {
  const k = crop.side / CROP;
  const xs = [pen.a.x, pen.b.x].map((x) => (crop.sx + x * k) / frameW), ys = [pen.a.y, pen.b.y].map((y) => (crop.sy + y * k) / frameH);
  const pad = 0.01;
  const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
  return { label: "pen", score: Math.round(pen.score * 100) / 100, box: { x, y, w: Math.max(...xs) - x + pad, h: Math.max(...ys) - y + pad } };
}
