// Attention model for Bodi Vision: head angle + eye gaze from MediaPipe Face Landmarker,
// compared against the user's own calibrated "focus zone". Pure functions, unit-tested.
//
// Only geometry is used: landmark positions and the eyeLook*/eyeBlink* blendshapes
// (where the eyes point and whether they're closed). No identity, no expressions, no emotion.

const deg = (r) => (r * 180) / Math.PI;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

// Face mesh indices
const F = { FOREHEAD: 10, CHIN: 152, NOSE: 1, L_CHEEK: 234, R_CHEEK: 454, L_EYE_TOP: 159, L_EYE_BOT: 145, R_EYE_TOP: 386, R_EYE_BOT: 374, L_IRIS: 468, R_IRIS: 473 };

function shape(blend, name) {
  const c = blend?.find?.((b) => b.categoryName === name);
  return c ? c.score : 0;
}

/**
 * Per-frame face metrics.
 * pitch: degrees, + = head tilted down (chin back, forehead toward camera)
 * yaw:   degrees, + = turned to the camera's right
 * gazeV: -1..1, + = eyes looking down (blendshapes, with iris position as backup)
 * gazeH: -1..1
 * blink: 0..1 eyes closed
 * faceY: vertical centre of the face in the frame (0 top … 1 bottom); drops when you crane down
 * size:  face height as a fraction of the frame
 */
export function faceMetrics(lm, blend) {
  if (!lm || lm.length < 468) return null;
  const top = lm[F.FOREHEAD], chin = lm[F.CHIN], l = lm[F.L_CHEEK], r = lm[F.R_CHEEK];
  const pitch = deg(Math.atan2((chin.z ?? 0) - (top.z ?? 0), chin.y - top.y));
  const yaw = deg(Math.atan2((r.z ?? 0) - (l.z ?? 0), r.x - l.x));
  const down = avg([shape(blend, "eyeLookDownLeft"), shape(blend, "eyeLookDownRight")]);
  const up = avg([shape(blend, "eyeLookUpLeft"), shape(blend, "eyeLookUpRight")]);
  const right = avg([shape(blend, "eyeLookOutLeft"), shape(blend, "eyeLookInRight")]);
  const left = avg([shape(blend, "eyeLookInLeft"), shape(blend, "eyeLookOutRight")]);
  const blink = avg([shape(blend, "eyeBlinkLeft"), shape(blend, "eyeBlinkRight")]);
  let gazeV = down - up;
  if (!blend?.length && lm.length >= 478) {
    // Iris position inside the eye opening: 0.5 = centre, larger = lower.
    const rel = (iris, t, b) => (lm[iris].y - lm[t].y) / Math.max(1e-4, lm[b].y - lm[t].y);
    gazeV = (avg([rel(F.L_IRIS, F.L_EYE_TOP, F.L_EYE_BOT), rel(F.R_IRIS, F.R_EYE_TOP, F.R_EYE_BOT)]) - 0.5) * 2;
  }
  return { pitch, yaw, gazeV, gazeH: right - left, blink, faceY: (top.y + chin.y) / 2, size: Math.abs(chin.y - top.y) };
}

/** Running stats for one calibration target. */
export class CalibrationRecorder {
  constructor() { this.samples = []; }
  add(m, target) { if (m) this.samples.push({ ...m, target }); }
  get count() { return this.samples.length; }
  /**
   * Build the focus zone: the range of head angle and gaze you used while looking
   * around your screen, plus margins. Needs samples from several targets.
   */
  build({ pitchMargin = 7, yawMargin = 10, gazeMargin = 0.18 } = {}) {
    const s = this.samples;
    const targets = new Set(s.map((x) => x.target));
    if (s.length < 15 || targets.size < 3) return null;
    // Trim the extremes of each metric so one glitchy frame doesn't widen the zone.
    const range = (k) => { const v = s.map((x) => x[k]).sort((a, b) => a - b); const i = Math.floor(v.length * 0.05); return [v[i], v[v.length - 1 - i]]; };
    const [pMin, pMax] = range("pitch"), [yMin, yMax] = range("yaw"), [gMin, gMax] = range("gazeV"), [fyMin, fyMax] = range("faceY");
    const [hMin, hMax] = range("gazeH");
    const center = s.filter((x) => x.target === "camera" || x.target === "center");
    return {
      version: 3,
      at: new Date().toISOString(),
      pitch: { min: pMin - pitchMargin, max: pMax + pitchMargin, rest: median(center.map((x) => x.pitch)) },
      yaw: { min: yMin - yawMargin, max: yMax + yawMargin },
      gazeV: { min: gMin - gazeMargin, max: gMax + gazeMargin },
      gazeH: { min: hMin - 0.17, max: hMax + 0.17 },
      faceY: { min: fyMin - 0.06, max: fyMax + 0.06 },
      size: median(s.map((x) => x.size)),
      blink: median(s.map((x) => x.blink)),
      samples: s.length,
    };
  }
}

/** A provisional zone from a few seconds of normal posture, used until the user calibrates. */
export function provisionalZone(samples) {
  if (samples.length < 10) return null;
  const p = median(samples.map((x) => x.pitch)), y = median(samples.map((x) => x.yaw)), g = median(samples.map((x) => x.gazeV)), fy = median(samples.map((x) => x.faceY));
  return {
    version: 2, provisional: true,
    pitch: { min: p - 14, max: p + 12, rest: p }, yaw: { min: y - 22, max: y + 22 },
    gazeV: { min: g - 0.4, max: g + 0.3 }, faceY: { min: fy - 0.12, max: fy + 0.12 },
    size: median(samples.map((x) => x.size)), blink: median(samples.map((x) => x.blink)),
  };
}

/**
 * Score one frame. Inputs:
 *   m      face metrics (or null when no face is visible)
 *   zone   focus zone (calibrated or provisional) or null
 *   phone  { score, held } from the object detector + hands, or null
 *   neckDown  boolean from pose (nose dropped toward shoulders), optional
 * Returns { status, label, score (0..1 phone-use likelihood), attention (0..1), parts }.
 */
// sens: 3 strict (default; any single clear signal counts), 2 balanced, 1 relaxed (cues must agree).
export function scoreAttention(m, zone, phone = null, neckDown = false, sens = 3) {
  const phoneSeen = !!phone;
  const phonePart = phoneSeen ? 0.35 + (phone.held ? 0.25 : 0) : 0;
  if (!m) {
    // No face: turned away, out of frame, or head dropped so far the face is lost.
    const score = clamp01(phonePart + (neckDown ? 0.35 : 0) + (phoneSeen && neckDown ? 0.1 : 0));
    const status = score >= 0.6 ? "phone" : neckDown ? "down" : "away";
    // Head dropped so far the face is lost while the neck is bent: that's looking down at a lap or phone.
    // Strict mode also counts a face that has simply gone from view (turned away or left).
    const gone = neckDown || sens >= 3;
    return { status, kind: status === "phone" ? "phone" : gone ? "drift" : null, label: status === "phone" ? "Phone likely" : neckDown ? "Head down" : "Face not visible", score, attention: 0, parts: { phone: phonePart, neck: neckDown ? 0.35 : 0, head: 0, eyes: 0 } };
  }
  if (!zone) {
    const phoneLikely = sens >= 3 ? phoneSeen : phonePart >= 0.6;
    return { kind: phoneLikely ? "phone" : null, status: phoneLikely ? "phone" : "calibrating", label: phoneLikely ? "Phone in hand" : "Learning your posture…", score: phonePart, attention: phoneLikely ? 0.4 : 1, parts: { phone: phonePart, head: 0, eyes: 0, neck: 0 } };
  }

  const downBy = m.pitch - zone.pitch.max; // degrees beyond the lowest focused head angle
  const eyesDownBy = m.gazeV - zone.gazeV.max; // beyond the lowest focused gaze
  const sankBy = m.faceY - zone.faceY.max; // face dropped lower in the frame (craning)
  const yawOut = m.yaw > zone.yaw.max ? m.yaw - zone.yaw.max : m.yaw < zone.yaw.min ? zone.yaw.min - m.yaw : 0;
  const eyesClosedLow = m.blink > Math.max(0.45, (zone.blink ?? 0.1) + 0.3) && downBy > -3; // lids drop when you look far down

  const head = 0.42 * clamp01(downBy / 12);
  const eyes = 0.38 * clamp01(Math.max(eyesDownBy / 0.25, eyesClosedLow ? 0.7 : 0));
  const neck = 0.15 * clamp01(Math.max(sankBy / 0.08, neckDown ? 1 : 0));
  const score = clamp01(head + eyes + neck + phonePart + (phoneSeen && (downBy > 0 || eyesDownBy > 0) ? 0.1 : 0));
  const gazeSide = zone.gazeH ? Math.max(0, m.gazeH - zone.gazeH.max, zone.gazeH.min - m.gazeH) : 0;
  let lookingDown, lookingSideways, phoneUse;
  if (sens >= 3) {
    // Strict: any one clear signal is enough.
    const pad = zone.provisional ? 2 : 0;
    lookingDown = downBy >= 2 + pad || eyesDownBy >= 0.05 + pad / 40 || eyesClosedLow || sankBy >= 0.05;
    lookingSideways = yawOut >= 6 + pad || gazeSide >= 0.06;
    phoneUse = phoneSeen;
  } else if (sens === 2) {
    lookingDown = (downBy >= 3 && eyesDownBy >= 0.04) || downBy >= 6 || eyesDownBy >= 0.12 || (eyesClosedLow && downBy >= 2);
    lookingSideways = yawOut >= 10 || (yawOut >= 5 && gazeSide >= 0.08);
    phoneUse = phoneSeen && (phone.held || downBy >= 2 || eyesDownBy >= 0.05);
  } else {
    // Relaxed: cues must agree near the boundary.
    lookingDown = downBy >= 3 && (eyesDownBy >= 0.07 || (eyesClosedLow && (sankBy >= 0.026 || neckDown)));
    lookingSideways = yawOut >= 18 || (yawOut >= 7 && gazeSide >= 0.09);
    phoneUse = phoneSeen && score >= 0.6 && (phone.held || downBy >= 3 || eyesDownBy >= 0.07);
  }
  // Before calibration the zone is a guess: strict still trusts it (with a small pad); the others need a clear, deep look down.
  const deepDown = downBy >= 8 && (eyesDownBy >= 0.1 || eyesClosedLow || sankBy >= 0.04 || neckDown);
  const drift = zone.provisional && sens < 3 ? deepDown : (lookingDown || lookingSideways);
  const kind = phoneUse ? "phone" : drift ? "drift" : null;
  const strength = kind === "drift"
    ? Math.max(0.6, clamp01(Math.max(score, yawOut / 28, 0.6 + (downBy - 3) / 55)))
    : kind === "phone" ? Math.max(0.6, score) : score;
  const inZone = downBy <= 0 && eyesDownBy <= 0 && yawOut === 0 && !eyesClosedLow;
  const attention = clamp01(1 - strength - clamp01(yawOut / 25) * 0.6);
  const status = phoneUse ? "phone" : yawOut > 0 ? "away" : !inZone ? "down" : "focused";
  const label = phoneUse ? "Phone likely" : drift ? (lookingSideways && !lookingDown ? "Looking away" : "Looking down") : status === "focused" ? "Focused" : "Watching";
  return { status, label, kind, score: strength, attention, inZone, parts: { head, eyes, neck, phone: phonePart }, downBy, eyesDownBy, yawOut };
}
