// Measures where focus time actually goes: working, distracted, idle (at the computer but not
// doing anything, e.g. AFK on an open tab) or away (screen locked). Pure, so it is unit-tested;
// background.js feeds it Chrome's idle state, the active tab and Bodi Vision's signals.

/** Seconds without keyboard or mouse input before Chrome reports "idle". */
export const IDLE_SECONDS = 90;
/** How long a Vision phone or look-away check-in keeps the time counted as distracted. */
const VISION_DISTRACTION_MS = 60_000;
/** How long Vision seeing the user look at the screen counts as reading, not idle. */
const VISION_LOOKING_MS = 20_000;
/** Measured time is sent to Bodi about this often while a session runs. */
export const REPORT_EVERY_MS = 60_000;

export const KINDS = ["working", "distracted", "idle", "away"];
const zero = () => ({ working: 0, distracted: 0, idle: 0, away: 0 });

/**
 * What the user is doing right now, or null outside focus time.
 * idleState is chrome.idle's "active" | "idle" | "locked".
 */
export function classify({ focusing, idleState, onBlockedPage, visionDistractedAt = 0, visionLookingAt = 0, now }) {
  if (!focusing) return null;
  if (idleState === "locked") return "away";
  if (onBlockedPage || now - visionDistractedAt < VISION_DISTRACTION_MS) return "distracted";
  // No input for a while, but Vision sees them reading the screen: still working.
  if (idleState === "idle") return now - visionLookingAt < VISION_LOOKING_MS ? "working" : "idle";
  return "working";
}

/**
 * Moves the meter to `kind` at `now`, crediting the time since the last change to the previous kind.
 * Chrome only reports "idle" after IDLE_SECONDS without input, so those last seconds of "working"
 * were really idle and are moved over.
 */
export function advance(meter, kind, now, key) {
  let m = meter && meter.key === key ? { ...meter, acc: { ...meter.acc } } : { key, kind: null, since: now, acc: zero(), reportedAt: now };
  if (m.kind) {
    const span = Math.max(0, Math.min(now - m.since, 10 * 60_000)); // a sleeping laptop isn't measured time
    if (m.kind === "working" && kind === "idle") {
      const late = Math.min(span, IDLE_SECONDS * 1000);
      m.acc.working += span - late;
      m.acc.idle += late;
    } else m.acc[m.kind] += span;
  }
  m.kind = kind;
  m.since = now;
  return m;
}

/** Whole seconds to report, or null when there is under a second. Leaves sub-second remainders in the meter. */
export function takeReport(meter) {
  const out = {};
  let total = 0;
  for (const k of KINDS) { out[k] = Math.floor(meter.acc[k] / 1000); total += out[k]; }
  if (!total) return { meter, report: null };
  const acc = { ...meter.acc };
  for (const k of KINDS) acc[k] -= out[k] * 1000;
  return { meter: { ...meter, acc }, report: out };
}
