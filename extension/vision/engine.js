// Bodi Vision engine: pure, DOM-free logic so it can be unit tested in Node.
// - analyzeFrame(): fuses object detections with pose and hand landmarks into one
//   "possible phone engagement" signal for a frame.
// - DistractionMachine: the detection state machine with persistence timer,
//   dropout tolerance, cooldown, pause and error handling.
// Nothing here sees pixels. Only boxes, scores and landmark coordinates.
import { scoreAttention } from "./attention.js";

export const STATES = Object.freeze({
  INACTIVE: "inactive",
  MONITORING: "monitoring",
  POSSIBLE: "possible_distraction",
  DETECTED: "distraction_detected",
  COOLDOWN: "cooldown",
  PAUSED: "paused",
  ERROR: "error",
});

export const DEFAULT_SETTINGS = Object.freeze({
  confidence: 0.5, // object score needed to count a phone (the detector is only a boost now)
  sustainSeconds: 2, // engagement must persist this long before a nudge
  sensitivity: 3, // 3 strict (any single clear signal), 2 balanced, 1 relaxed (cues must agree)
  fps: 8, // face/pose inference rate; the phone detector runs at most ~3 times a second
  cooldownSeconds: 45, // no repeat nudges/events inside this window
  dropoutMs: 800, // short detector misses inside the persistence window are tolerated
  useFace: true, // head angle + eye gaze vs your calibrated focus zone (main signal)
  usePose: true,
  useHands: true,
  showLandmarks: true,
  notify: true, // desktop notification on nudge
  sendEvents: true, // POST phone_detected to the Bodi backend when paired
});

export const LIMITS = Object.freeze({
  confidence: [0.2, 0.95],
  sustainSeconds: [1, 60],
  sensitivity: [1, 3],
  fps: [1, 15],
  cooldownSeconds: [10, 1800],
  dropoutMs: [0, 3000],
});

export function sanitizeSettings(input = {}) {
  const out = { ...DEFAULT_SETTINGS };
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
    const v = input[k];
    if (v === undefined || v === null || v === "") continue;
    if (typeof def === "boolean") out[k] = v === true || v === "true" || v === "on";
    else {
      const n = Number(v);
      if (!Number.isFinite(n)) continue;
      const [lo, hi] = LIMITS[k] || [-Infinity, Infinity];
      out[k] = Math.min(hi, Math.max(lo, n));
    }
  }
  return out;
}

// Pose landmark indices (BlazePose 33-point topology).
const P = { NOSE: 0, L_EAR: 7, R_EAR: 8, L_SH: 11, R_SH: 12, L_WRIST: 15, R_WRIST: 16, L_PINKY: 17, R_PINKY: 18, L_INDEX: 19, R_INDEX: 20, L_THUMB: 21, R_THUMB: 22 };
const HAND_POSE_POINTS = [P.L_WRIST, P.R_WRIST, P.L_PINKY, P.R_PINKY, P.L_INDEX, P.R_INDEX, P.L_THUMB, P.R_THUMB];
const VIS = 0.5;

const visible = (pt) => pt && (pt.visibility === undefined || pt.visibility >= VIS);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Normalise a MediaPipe Detection (pixel box) to {box:{x,y,w,h} in 0..1, score, label}. */
export function normaliseDetection(det, width, height) {
  const c = det.categories?.[0];
  const b = det.boundingBox;
  if (!c || !b || !width || !height) return null;
  return {
    label: c.categoryName || c.displayName || "object",
    score: c.score ?? 0,
    box: { x: b.originX / width, y: b.originY / height, w: b.width / width, h: b.height / height },
  };
}

export function isPhone(d) {
  return /^(cell phone|mobile phone|phone|cellphone)$/i.test(d?.label || "");
}

/** Is any point inside the box, grown by `pad` (fraction of the box's larger side)? */
export function nearBox(points, box, pad = 0.35) {
  const m = Math.max(box.w, box.h) * pad;
  const x0 = box.x - m, y0 = box.y - m, x1 = box.x + box.w + m, y1 = box.y + box.h + m;
  return points.some((p) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1);
}

/**
 * Per-session memory used by analyzeFrame (head baseline calibration, phone track,
 * body motion). Create one per monitoring run; call reset() on resume.
 */
export class FrameMemory {
  constructor() { this.reset(); }
  reset() {
    this.pitchSamples = []; // first frames calibrate "upright" head pitch for this user and camera
    this.baseline = null;
    this.phoneTrack = []; // [{t, cx, cy}]
    this.lastShoulder = null;
    this.motion = 0; // EMA of shoulder-midpoint movement (normalised units per frame)
    this.gripSeen = []; // timestamps of frames with a pen grip on the desk
    this.writingUntil = 0; // writing stays "on" briefly so a hidden hand or a blink doesn't flip it
  }
}

const CALIBRATION_FRAMES = 10;
const GRIP_WINDOW_MS = 1500; // a pen grip must show up in a couple of frames inside this window
const GRIP_MIN_FRAMES = 2;
const WRITING_HOLD_MS = 4000; // stay in "writing" this long after the grip was last seen
const TABLET_AREA = 0.07; // a "phone" box bigger than this fraction of the frame is a tablet or page
const SURFACE_LABELS = /^(book|laptop|tv|keyboard)$/i; // things you write on or beside
const PEN_LIKE = /^(pen|toothbrush|knife|scissors|fork|spoon)$/i; // "pen" comes from pen.js; COCO itself has no pen, these are its usual mislabels

/**
 * Pen grip from 21 hand landmarks: thumb and index tips pinched together with the middle
 * finger tucked beside them (tripod), ring and pinky curled. Holding a phone spreads the
 * thumb across the screen, so it doesn't pass.
 * Returns { tip, size } (tip = where the pen meets the page) or null.
 */
export function penGrip(hand, loose = false) {
  if (!hand || hand.length < 21) return null;
  const w = hand[0], thumb = hand[4], index = hand[8], middle = hand[12], ring = hand[16], pinky = hand[20];
  const size = dist(w, hand[9]);
  if (size < 0.025) return null;
  const pinch = dist(thumb, index) / size;
  const tripod = dist(middle, index) / size;
  const ringCurl = dist(ring, w) / size, pinkyCurl = dist(pinky, w) / size;
  // loose: just a rough pinch, used to look for a pen (and accepted when one is found).
  if (loose ? pinch > 0.85 || tripod > 1.1 : pinch > 0.5 || tripod > 0.75 || ringCurl > 1.5 || pinkyCurl > 1.4) return null;
  return { tip: mid(thumb, index), size, hand };
}

/**
 * Is the user writing on paper or a tablet? Needs a pen grip low in the frame (the desk, which
 * the camera sees when the laptop lid is tilted down a bit) on a couple of recent frames.
 * A page, notebook or tablet under the hand, or a pen-like object in it, confirms it faster.
 */
export function detectWriting(hands, objects, t, mem) {
  const low = (g) => g && g.tip.y >= 0.4;
  const pens = objects.filter((o) => o.label === "pen");
  const strict = (hands || []).map((h) => penGrip(h)).filter(low);
  // A seen pen also accepts a rougher grip (people hold pens all sorts of ways).
  const loose = (hands || []).filter((h) => !strict.some((g) => g.hand === h)).map((h) => penGrip(h, true))
    .filter((g) => low(g) && pens.some((p) => nearBox([g.tip], p.box, 0.5)));
  const grips = [...strict, ...loose];
  const surface = objects.find((o) => (SURFACE_LABELS.test(o.label) || (isPhone(o) && o.box.w * o.box.h >= TABLET_AREA)) && o.score >= 0.3 && grips.some((g) => nearBox([g.tip], o.box, 0.25)));
  const pen = objects.find((o) => PEN_LIKE.test(o.label) && o.score >= 0.3 && grips.some((g) => nearBox([g.tip], o.box, 0.5)));
  if (grips.length) mem.gripSeen.push(t);
  mem.gripSeen = mem.gripSeen.filter((x) => t - x <= GRIP_WINDOW_MS);
  if (grips.length && (surface || pen || mem.gripSeen.length >= GRIP_MIN_FRAMES)) mem.writingUntil = t + WRITING_HOLD_MS;
  return { active: t < mem.writingUntil, grips, surface: surface?.label || null, pen: !!pen };
}
const STATIONARY_MS = 3000;
const STATIONARY_EPS = 0.02;

/**
 * Head pitch proxy: vertical distance from nose up to shoulder line, in shoulder widths.
 * Upright ≈ 0.5-0.9 depending on camera; it shrinks as the head drops.
 * Yaw proxy: nose offset from ear midpoint, in ear-widths (-0.5 … 0.5).
 */
export function headMetrics(lm) {
  if (!lm) return null;
  const nose = lm[P.NOSE], ls = lm[P.L_SH], rs = lm[P.R_SH], le = lm[P.L_EAR], re = lm[P.R_EAR];
  if (!visible(nose) || !visible(ls) || !visible(rs)) return null;
  const sh = mid(ls, rs);
  const width = dist(ls, rs);
  if (width < 0.02) return null;
  const pitch = (sh.y - nose.y) / width;
  let yaw = null;
  if (visible(le) && visible(re)) {
    const em = mid(le, re); const ew = dist(le, re);
    if (ew > 0.01) yaw = (nose.x - em.x) / ew;
  }
  return { pitch, yaw, shoulders: sh, shoulderWidth: width };
}

/**
 * Fuse one frame's results into a signal.
 * @param {object} f
 * @param {Array} f.objects  normalised detections (see normaliseDetection)
 * @param {Array|null} f.pose  33 pose landmarks (normalised) for the first person, or null
 * @param {Array<Array>} f.hands  arrays of 21 hand landmarks (normalised)
 * @param {number} f.t  timestamp ms
 * @param {object} settings
 * @param {FrameMemory} mem
 */
export function analyzeFrame({ objects = [], pose = null, hands = [], face = null, zone = null, t = 0 }, settings, mem) {
  const phones = objects.filter((o) => isPhone(o) && o.score >= settings.confidence).sort((a, b) => b.score - a.score);
  let phone = phones[0] || null;

  // Head and posture
  const head = settings.usePose ? headMetrics(pose) : null;
  let headDown = false;
  if (head) {
    if (mem.baseline === null) {
      // Calibrate only while no phone is up, so the baseline is the user's normal working posture.
      if (!phone) {
        mem.pitchSamples.push(head.pitch);
        if (mem.pitchSamples.length >= CALIBRATION_FRAMES) {
          const s = [...mem.pitchSamples].sort((a, b) => a - b);
          mem.baseline = s[Math.floor(s.length / 2)];
        }
      }
    }
    const ref = mem.baseline ?? 0.6;
    headDown = head.pitch < ref * 0.55 || head.pitch < 0.12;
    if (mem.lastShoulder) mem.motion = mem.motion * 0.8 + dist(mem.lastShoulder, head.shoulders) * 0.2;
    mem.lastShoulder = head.shoulders;
  }

  // Hand points: hand landmarker first (precise), pose wrist/fingers as fallback
  const handPts = [];
  if (settings.useHands) for (const h of hands || []) handPts.push(...h);
  if (settings.usePose && pose) for (const i of HAND_POSE_POINTS) if (visible(pose[i])) handPts.push(pose[i]);

  // Writing notes on paper or an iPad looks like "head down" to the face model. A pen grip on
  // the desk overrides that. A tablet under the pen hand is a writing surface, not a phone.
  const writing = settings.useHands ? detectWriting(hands, objects, t, mem) : { active: false, grips: [] };
  const gripHands = new Set(writing.grips.map((g) => g.hand));
  if (phone && writing.active) {
    const otherHandPts = (hands || []).filter((h) => !gripHands.has(h)).flat();
    const tablet = phone.box.w * phone.box.h >= TABLET_AREA;
    if (tablet || !(otherHandPts.length && nearBox(otherHandPts, phone.box))) phone = null;
  }

  let held = false, stationary = false;
  if (phone) {
    held = handPts.length > 0 && nearBox(handPts, phone.box);
    const cx = phone.box.x + phone.box.w / 2, cy = phone.box.y + phone.box.h / 2;
    mem.phoneTrack.push({ t, cx, cy });
    mem.phoneTrack = mem.phoneTrack.filter((p) => t - p.t <= STATIONARY_MS + 500);
    const span = mem.phoneTrack.length ? t - mem.phoneTrack[0].t : 0;
    if (span >= STATIONARY_MS) {
      const moved = Math.max(...mem.phoneTrack.map((p) => Math.hypot(p.cx - cx, p.cy - cy)));
      stationary = moved < STATIONARY_EPS;
    }
  } else {
    mem.phoneTrack = [];
  }

  // Face-based attention (calibrated head angle + gaze) is the main signal when available.
  if (settings.useFace && (face || zone)) {
    const phoneInfo = phone && !(stationary && !held) ? { score: phone.score, held } : null;
    let att = scoreAttention(face, zone, phoneInfo, headDown, Math.round(settings.sensitivity ?? 3));
    if (writing.active && att.kind !== "phone") {
      att = { ...att, kind: null, status: "writing", label: "Writing notes (fine)", score: 0, attention: 1, inZone: true };
    }
    return {
      t,
      phone: phone ? { score: phone.score, box: phone.box } : null,
      confidence: Math.round(att.score * 100) / 100,
      held, stationary, headDown,
      head: head ? { pitch: head.pitch, yaw: head.yaw, baseline: mem.baseline } : null,
      motion: mem.motion,
      face, attention: att, writing: writing.active,
      engaged: !!att.kind, kind: att.kind, reason: att.label.toLowerCase(),
    };
  }

  // Fallback without face tracking. A visible phone alone is not proof of distraction.
  let engaged = false, reason = "no phone";
  const havePoseOrHands = !!head || handPts.length > 0;
  if (phone) {
    if (held) { engaged = true; reason = "phone appears to be in hand"; }
    else if (headDown && !stationary) { engaged = true; reason = "head down toward a phone"; }
    else if (!havePoseOrHands && !stationary) { engaged = true; reason = "phone visible and moving (no body tracking)"; }
    else reason = stationary ? "phone resting, not held" : "phone visible, not held";
  } else if (writing.active) {
    reason = "writing notes (not a distraction)";
  } else if (headDown) {
    reason = "looking down, no phone (not a distraction)";
  }

  return {
    t,
    phone: phone ? { score: phone.score, box: phone.box } : null,
    confidence: phone ? phone.score : 0,
    held, stationary, headDown,
    head: head ? { pitch: head.pitch, yaw: head.yaw, baseline: mem.baseline } : null,
    motion: mem.motion, writing: writing.active,
    engaged, kind: engaged ? "phone" : null, reason,
  };
}

/**
 * Detection state machine.
 * inactive → monitoring → possible_distraction → distraction_detected → cooldown → monitoring
 * Any running state → paused (resume returns to monitoring, or to cooldown if one is still running).
 * Any state → error (camera loss etc.); start() recovers.
 */
export class DistractionMachine {
  constructor(settings = DEFAULT_SETTINGS) {
    this.settings = sanitizeSettings(settings);
    this.state = STATES.INACTIVE;
    this.error = null;
    this.cooldownUntil = 0;
    this.listeners = new Set();
    this._resetTimer();
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _emit(ev) { for (const fn of this.listeners) fn(ev); }
  _set(state, extra = {}) {
    const prev = this.state;
    this.state = state;
    if (prev !== state) this._emit({ type: "state", state, prev, ...extra });
  }
  _resetTimer() { this.since = 0; this.lastSeen = 0; this.confSum = 0; this.confN = 0; this.kind = null; this.detectedAt = 0; }

  setSettings(s) { this.settings = sanitizeSettings({ ...this.settings, ...s }); }

  start(now = Date.now()) {
    this.error = null;
    this._resetTimer();
    this._set(now < this.cooldownUntil ? STATES.COOLDOWN : STATES.MONITORING);
  }
  pause() {
    if (this.state === STATES.INACTIVE || this.state === STATES.ERROR) return;
    this._resetTimer();
    this._set(STATES.PAUSED);
  }
  resume(now = Date.now()) { if (this.state === STATES.PAUSED) this.start(now); }
  stop() { this._resetTimer(); this._set(STATES.INACTIVE); }
  fail(message) { this._resetTimer(); this.error = message; this._set(STATES.ERROR, { error: message }); }
  get running() { return [STATES.MONITORING, STATES.POSSIBLE, STATES.DETECTED, STATES.COOLDOWN].includes(this.state); }

  /** Feed one frame's signal. Returns the trigger payload when a nudge fires, else null. */
  update(signal, now = Date.now()) {
    const s = this.settings;
    switch (this.state) {
      case STATES.MONITORING:
        if (signal.engaged) {
          this.since = now; this.lastSeen = now; this.confSum = signal.confidence; this.confN = 1; this.kind = signal.kind || "phone";
          this._set(STATES.POSSIBLE, { reason: signal.reason });
        }
        return null;
      case STATES.POSSIBLE: {
        // Looking down at a phone flickers between "phone" (detector sees it) and "drift"
        // (head and eyes down, phone out of view). Both are the same distraction, so a kind
        // change keeps the timer running; a seen phone upgrades the episode to "phone".
        if (signal.engaged && signal.kind === "phone") this.kind = "phone";
        if (signal.engaged && now - this.lastSeen > Math.max(s.dropoutMs, 1500)) {
          this._resetTimer();
          this._set(STATES.MONITORING);
          return this.update(signal, now);
        }
        if (signal.engaged) { this.lastSeen = now; this.confSum += signal.confidence; this.confN++; }
        else if (now - this.lastSeen > s.dropoutMs) {
          this._resetTimer();
          this._set(STATES.MONITORING, { reason: "signal cleared before threshold" });
          return null;
        }
        if (signal.engaged && now - this.since >= Math.max(s.sustainSeconds, this.kind === "drift" && s.sensitivity <= 1 ? 7 : 0) * 1000) {
          const payload = {
            kind: this.kind,
            confidence: Math.round((this.confSum / Math.max(1, this.confN)) * 100) / 100,
            duration: Math.round((now - this.since) / 1000),
            reason: signal.reason,
            at: now,
          };
          this.detectedAt = now;
          this.cooldownUntil = now + s.cooldownSeconds * 1000;
          this._set(STATES.DETECTED, payload);
          this._emit({ type: "trigger", ...payload });
          return payload;
        }
        return null;
      }
      case STATES.DETECTED:
        // Hold the detected state briefly so it is visible, then cool down.
        if (now - this.detectedAt >= 2000) this._set(STATES.COOLDOWN);
        return null;
      case STATES.COOLDOWN:
        if (now >= this.cooldownUntil) {
          this._resetTimer();
          this._set(STATES.MONITORING, { reason: "cooldown over" });
        }
        return null;
      default:
        return null;
    }
  }

  cooldownRemaining(now = Date.now()) { return Math.max(0, Math.ceil((this.cooldownUntil - now) / 1000)); }
}
