// Bodi Vision on the Bodi website (/vision): camera, local MediaPipe inference, calibration, overlay and UI.
// Everything runs on this device. Frames are processed in memory and dropped; nothing is stored or uploaded.
// Check-ins go to the Bodi Chrome extension through the site bridge when it's installed (it adds desktop
// nudges and the paired session), otherwise straight to this browser's Bodi workspace.
import { FilesetResolver, ObjectDetector, PoseLandmarker, HandLandmarker, FaceLandmarker } from "./vision_bundle.mjs";
import { analyzeFrame, DistractionMachine, FrameMemory, STATES, DEFAULT_SETTINGS, sanitizeSettings, normaliseDetection, isPhone, penGrip } from "./engine.js";
import { faceMetrics, CalibrationRecorder, provisionalZone } from "./attention.js";
import { CROP, cropFor, toGray, findPen, penDetection } from "./pen.js";

// Pen finder: scales a crop around each hand to CROP×CROP and looks for a stick through the pinch.
const penCanvas = new OffscreenCanvas(CROP, CROP);
const penCtx = penCanvas.getContext("2d", { willReadFrequently: true });
function findPens(frame, w, h, hands) {
  const out = [];
  for (const hand of hands) {
    const g = penGrip(hand, true);
    if (!g || g.tip.y < 0.4) continue;
    const crop = cropFor(hand, w, h), k = CROP / crop.side;
    penCtx.drawImage(frame, crop.sx, crop.sy, crop.side, crop.side, 0, 0, CROP, CROP);
    const gray = toGray(penCtx.getImageData(0, 0, CROP, CROP).data);
    const pen = findPen(gray, hand.map((p) => ({ x: (p.x * w - crop.sx) * k, y: (p.y * h - crop.sy) * k })));
    if (pen) out.push(penDetection(pen, crop, w, h));
  }
  return out;
}

const $ = (id) => document.getElementById(id);
const pct = (x) => `${Math.round(x * 100)}%`;
const params = new URLSearchParams(location.search);
const setupOnly = false; // calibration now runs in this same page
const calibrateFirst = params.get("setup") === "1";

// Open MediaPipe runtime and models (same version the extension bundled before).
const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm";
const MODELS = "https://storage.googleapis.com/mediapipe-models/";
const MODEL = {
  "face_landmarker.task": "face_landmarker/face_landmarker/float16/latest/face_landmarker.task",
  "efficientdet_lite2.tflite": "object_detector/efficientdet_lite2/float16/latest/efficientdet_lite2.tflite",
  "pose_landmarker_lite.task": "pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task",
  "hand_landmarker.task": "hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task",
};
const url = (p) => p === "vendor/mediapipe/wasm" ? WASM : p.startsWith("models/") ? MODELS + MODEL[p.slice(7)] : "/vision/" + p.replace(/^vision\//, "");

// ---------- storage (this browser) ----------
const store = {
  get(keys) { const out = {}; for (const k of keys) { try { const v = localStorage.getItem("bodi." + k); if (v !== null) out[k] = JSON.parse(v); } catch { /* ignore */ } } return out; },
  set(obj) { for (const [k, v] of Object.entries(obj)) { try { localStorage.setItem("bodi." + k, JSON.stringify(v)); } catch { /* storage off */ } } },
};

// ---------- the Bodi extension, through the site bridge ----------
const hasExtension = () => !!document.documentElement.dataset.bodiExtension;
function bridge(type, extra = {}, timeoutMs = 8000) {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    const done = (r) => { removeEventListener("message", onMsg); clearTimeout(timer); resolve(r); };
    const onMsg = (e) => {
      if (e.source !== window || e.origin !== location.origin || e.data?.source !== "bodi-extension" || e.data.id !== id) return;
      done({ ok: !!e.data.ok, data: e.data.data, error: e.data.error });
    };
    const timer = setTimeout(() => done({ ok: false, error: "timeout" }), timeoutMs);
    addEventListener("message", onMsg);
    window.postMessage({ source: "bodi-site", type, id, ...extra }, location.origin);
  });
}
// Every 10 s, tell the extension whether the user is looking at the screen or holding a phone, so
// reading without typing still counts as working time and phone time counts as distracted.
let presenceAt = 0, presenceKey = "";
function reportPresence(signal) {
  if (!hasExtension()) return;
  const phone = signal.kind === "phone";
  const looking = !signal.kind && (signal.attention ?? 0) >= 0.5;
  const key = `${looking}:${phone}`;
  if (key === presenceKey && Date.now() - presenceAt < 10_000) return;
  presenceAt = Date.now(); presenceKey = key;
  void bridge("vision_presence", { looking, phone }, 3000);
}
async function send(msg) {
  if (msg.type === "vision:status") {
    if (hasExtension()) return bridge("vision_status", { active: msg.active, state: msg.state }, 3000);
    return { ok: true };
  }
  if (msg.type === "vision:trigger") {
    if (hasExtension()) {
      const r = await bridge("vision_trigger", { kind: msg.kind, confidence: msg.confidence, duration: msg.duration, settings: msg.settings });
      return r.ok ? { ok: true, data: r.data } : { ok: false, data: { ok: false, reason: r.error === "timeout" ? "queued" : "not_paired" } };
    }
    // No extension here: send the check-in to this browser's Bodi workspace.
    if (msg.settings?.notify !== false && "Notification" in window && Notification.permission === "granted") {
      new Notification("Quick check-in from Bodi", { body: msg.kind === "drift" ? "Ready to get back to your task?" : "Phone down? Ready to get back to your task?", icon: "/bodi/mood/mood-watch-256.webp" });
    }
    if (msg.settings?.sendEvents === false) return { ok: true, data: { ok: false, reason: "events_off" } };
    const type = msg.kind === "drift" ? "attention_drift" : "phone_detected";
    try {
      const res = await fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ eventId: crypto.randomUUID(), type, occurredAt: new Date().toISOString(), data: { confidence: Math.min(1, Math.max(0, msg.confidence || 0)), duration: Math.min(3600, Math.max(0, Math.round(msg.duration || 0))) } }) });
      const j = await res.json().catch(() => ({}));
      return { ok: true, data: res.ok ? { ok: true, type } : { ok: false, type, reason: j.error || `http_${res.status}` } };
    } catch { return { ok: true, data: { ok: false, type, reason: "queued" } }; }
  }
  return { ok: false };
}

const STATE_LABEL = {
  inactive: "Inactive", monitoring: "Monitoring", possible_distraction: "Distracted",
  distraction_detected: "Check-in sent", cooldown: "Monitoring", paused: "Paused", error: "Error", loading: "Starting",
};
const DETECT_EVERY_MS = 350; // phone detector cadence (heavier model)

// ---------- settings + calibration ----------
const stored = store.get(["visionSettings", "visionCalibration"]);
let settings = sanitizeSettings(stored.visionSettings);
// v0.5.7 brings the live overlay back on by default, even for settings saved while it was off.
if (!stored.visionSettings) {
  // Strict and quick by default, with the live overlay on.
  settings = sanitizeSettings({ ...settings, showLandmarks: true, sensitivity: 3, sustainSeconds: 2, cooldownSeconds: 45 });
  store.set({ visionSettings: settings });
}
let zone = [2, 3].includes(stored.visionCalibration?.version) ? stored.visionCalibration : null;
const machine = new DistractionMachine(settings);
const memory = new FrameMemory();
let provisionalSamples = [];

function renderSettings() {
  const f = $("settings");
  for (const [k, v] of Object.entries(settings)) {
    const el = f.elements[k];
    if (!el) continue;
    if (el.type === "checkbox") el.checked = !!v; else el.value = v;
    const out = $(k + "Out");
    if (out) out.textContent = k === "confidence" ? pct(v) : k === "sensitivity" ? ["", "Relaxed", "Balanced", "Strict"][v] : String(v);
  }
}
async function saveSettings(patch) {
  settings = sanitizeSettings({ ...settings, ...patch });
  machine.setSettings(settings);
  store.set({ visionSettings: settings });
  renderSettings();
  if (ticker && running()) ticker.postMessage({ interval: 1000 / settings.fps });
}
$("settings").addEventListener("input", (e) => {
  const el = e.target;
  if (!el.name) return;
  saveSettings({ [el.name]: el.type === "checkbox" ? el.checked : Number(el.value) });
});
$("resetSettings").addEventListener("click", () => saveSettings({ ...DEFAULT_SETTINGS }));
renderSettings();

// ---------- models (bundled; loaded once) ----------
let fileset = null, detector = null, poseLm = null, handLm = null, faceLm = null, delegate = "GPU";
async function create(Task, opts) {
  const make = () => Task.createFromOptions(fileset, { ...opts, baseOptions: { ...opts.baseOptions, delegate } });
  try { return await make(); }
  catch (e) {
    if (delegate !== "GPU") throw e;
    console.warn("GPU delegate failed, using CPU", e);
    delegate = "CPU";
    return make();
  }
}
async function loadModels() {
  fileset ??= await FilesetResolver.forVisionTasks(url("vendor/mediapipe/wasm"));
  faceLm ??= await create(FaceLandmarker, { baseOptions: { modelAssetPath: url("models/face_landmarker.task") }, runningMode: "VIDEO", numFaces: 1, outputFaceBlendshapes: true });
  if (setupOnly) return;
  detector ??= await create(ObjectDetector, { baseOptions: { modelAssetPath: url("models/efficientdet_lite2.tflite") }, runningMode: "VIDEO", scoreThreshold: 0.25, maxResults: 8 });
  if (settings.usePose) poseLm ??= await create(PoseLandmarker, { baseOptions: { modelAssetPath: url("models/pose_landmarker_lite.task") }, runningMode: "VIDEO", numPoses: 1 });
}
async function ensureHands() {
  handLm ??= await create(HandLandmarker, { baseOptions: { modelAssetPath: url("models/hand_landmarker.task") }, runningMode: "VIDEO", numHands: 2 });
  return handLm;
}

// ---------- camera ----------
const video = $("video");
let stream = null, source = null;

/** Pulls frames straight from the camera track so inference keeps running when this tab is hidden. */
class FrameSource {
  constructor(track) {
    this.closed = false; this.latest = null;
    if ("MediaStreamTrackProcessor" in window) {
      this.reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
      this.pump();
    }
  }
  async pump() {
    try {
      while (!this.closed) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (this.closed) { value.close(); break; }
        this.latest?.close();
        this.latest = value;
      }
    } catch { /* track ended */ }
  }
  /** Returns a frame the caller must close(), or null when there is no new frame. */
  take() {
    if (this.reader) { const f = this.latest; this.latest = null; return f; }
    if (video.readyState >= 2 && video.currentTime !== this.lastTime) { this.lastTime = video.currentTime; return video; }
    return null;
  }
  stop() { this.closed = true; this.reader?.cancel().catch(() => {}); this.latest?.close(); this.latest = null; }
}

function cameraError(e) {
  const n = e?.name || "";
  if (n === "NotAllowedError" || n === "SecurityError") return ["Camera permission was blocked", "Allow camera access for Bodi in the address bar (camera icon) or in chrome://settings/content/camera, then try again. Bodi Vision stays off until you allow it."];
  if (n === "NotFoundError" || n === "OverconstrainedError" || n === "DevicesNotFoundError") return ["No camera found", "Connect a webcam, then try again."];
  if (n === "NotReadableError" || n === "TrackStartError" || n === "AbortError") return ["Camera is busy", "Another app may be using the camera. Close it, then try again."];
  return ["Camera problem", e?.message || String(e)];
}

async function openCamera() {
  // Ask for a wide frame so the whole desk and your hands are in view; the preview is never cropped.
  stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 1280 }, height: { ideal: 720 }, aspectRatio: { ideal: 16 / 9 }, frameRate: { ideal: 15, max: 30 }, resizeMode: "none" } });
  const track = stream.getVideoTracks()[0];
  try { const z = track.getCapabilities?.().zoom; if (z) await track.applyConstraints({ advanced: [{ zoom: z.min }] }); } catch { /* zoom not supported */ }
  track.addEventListener("ended", () => { if (running()) fail("Camera disconnected", "The camera stopped sending video. Reconnect it, then try again."); });
  video.srcObject = stream;
  await video.play().catch(() => {});
  const s = track.getSettings();
  if (s.width && s.height) $("stage").style.aspectRatio = `${s.width} / ${s.height}`;
  source = new FrameSource(track);
  $("stage").classList.add("live");
}

function releaseCamera() {
  source?.stop(); source = null;
  if (stream) for (const t of stream.getTracks()) t.stop();
  stream = null;
  video.srcObject = null;
  $("stage").classList.remove("live");
  clearOverlay();
}

// ---------- loop ----------
let ticker = null, busy = false, lastTs = 0, lastSignal = null, lastObjects = [], lastDetectAt = 0, lastFace = null, lastHandsAt = 0;
const HANDS_IDLE_MS = 600; // while you look focused, check for a pen grip a couple of times a second
let calib = null; // active calibration session
const running = () => machine.running;

function startTicker() {
  ticker ??= new Worker("/vision/ticker.js");
  ticker.onmessage = () => step();
  ticker.postMessage({ interval: 1000 / settings.fps });
}
function stopTicker() { ticker?.postMessage({ interval: 0 }); }

async function step() {
  if (busy || !running() || !source || !faceLm) return;
  const frame = source.take();
  if (!frame) return;
  busy = true;
  try {
    const w = frame.displayWidth || frame.videoWidth, h = frame.displayHeight || frame.videoHeight;
    const ts = Math.max(performance.now(), lastTs + 1); lastTs = ts;

    // Face: head angle + gaze (main signal)
    let face = null, faceLms = null;
    if (setupOnly || settings.useFace) {
      const r = faceLm.detectForVideo(frame, ts);
      faceLms = r.faceLandmarks?.[0] || null;
      face = faceMetrics(faceLms, r.faceBlendshapes?.[0]?.categories);
    }
    lastFace = face;
    if (setupOnly) {
      calib?.onFace(face);
      return;
    }

    // Phone detector on the full frame, a few times a second
    if (ts - lastDetectAt >= DETECT_EVERY_MS) {
      lastDetectAt = ts;
      lastObjects = detector.detectForVideo(frame, ts).detections.map((d) => normaliseDetection(d, w, h)).filter(Boolean);
    }
    let objects = lastObjects;
    const phoneSeen = objects.some((o) => isPhone(o) && o.score >= settings.confidence);
    let pose = null, hands = [];
    if (settings.usePose) {
      if (!poseLm) await loadModels();
      pose = poseLm.detectForVideo(frame, ts).landmarks?.[0] || null;
    }
    // Hands: always when a phone is seen, or when your head drops / you're writing (to tell
    // note-taking from distraction); otherwise a light check now and then.
    const lookingDown = !face || (lastSignal?.attention && lastSignal.attention.status !== "focused") || lastSignal?.headDown || lastSignal?.writing;
    if (settings.useHands && (phoneSeen || lookingDown || ts - lastHandsAt >= HANDS_IDLE_MS)) {
      lastHandsAt = ts;
      hands = (await ensureHands()).detectForVideo(frame, ts).landmarks || [];
    }
    if (hands.length) { const pens = findPens(frame, w, h, hands); if (pens.length) objects = [...objects, ...pens]; }

    if (calib) calib.onFace(face);

    // Until calibrated, learn a generous provisional zone from the first seconds of normal posture.
    let z = zone;
    if (!z && face) {
      if (provisionalSamples.length < 40) provisionalSamples.push(face);
      z = provisionalZone(provisionalSamples);
    }
    const signal = analyzeFrame({ objects, pose, hands, face, zone: calib ? null : z, t: Date.now() }, settings, memory);
    if (!calib) machine.update(signal, Date.now());
    lastSignal = signal;
    if (!calib) reportPresence(signal);
    frames++;
    if (!document.hidden) { draw(objects, pose, hands, faceLms, signal); renderSignals(signal); renderDetail(signal, objects, z); }
  } catch (e) {
    console.error("inference failed", e);
  } finally {
    if (frame && frame !== video) frame.close();
    busy = false;
  }

}

// ---------- drawing (mirrored to match the preview) ----------
const canvas = $("overlay"), ctx = canvas.getContext("2d");
const POSE_EDGES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [15, 17], [15, 19], [15, 21], [16, 18], [16, 20], [16, 22], [11, 23], [12, 24]];
const FACE_OUTLINE = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109, 10];
const STATUS_COLOR = { writing: "#8FE0B9", focused: "#8FE0B9", down: "#F4D58D", away: "#A99BE6", phone: "#F0A59A", calibrating: "#8BE3F0" };
function clearOverlay() { ctx.clearRect(0, 0, canvas.width, canvas.height); }
function draw(objects, pose, hands, faceLms, signal) {
  const r = canvas.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  if (canvas.width !== Math.round(r.width * dpr) || canvas.height !== Math.round(r.height * dpr)) { canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr); }
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  if (!settings.showLandmarks) return;
  const X = (x) => (1 - x) * W, Y = (y) => y * H;
  ctx.lineWidth = 2 * dpr; ctx.font = `${12 * dpr}px "Mona Sans", system-ui`;
  const color = STATUS_COLOR[signal.attention?.status] || "#8BE3F0";

  if (faceLms) {
    ctx.strokeStyle = color; ctx.lineWidth = 2.5 * dpr;
    ctx.beginPath();
    FACE_OUTLINE.forEach((i, k) => { const p = faceLms[i]; k ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y)); });
    ctx.stroke();
    if (faceLms.length >= 478) {
      ctx.fillStyle = color;
      for (const i of [468, 473]) { const p = faceLms[i]; ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), 3.5 * dpr, 0, 7); ctx.fill(); }
    }
    // Head direction arrow from the nose
    const n = faceLms[1], f = signal.face;
    if (n && f) {
      const len = 60 * dpr, a = (f.yaw * Math.PI) / 180, b = ((f.pitch - (zone?.pitch?.rest ?? 0)) * Math.PI) / 180;
      ctx.beginPath(); ctx.moveTo(X(n.x), Y(n.y)); ctx.lineTo(X(n.x) - Math.sin(a) * len, Y(n.y) + Math.sin(b) * len); ctx.stroke();
    }
  }
  for (const o of objects) {
    const phone = isPhone(o), strong = phone && o.score >= settings.confidence, pen = o.label === "pen";
    if (!phone && !pen && o.score < 0.5) continue;
    ctx.lineWidth = 2 * dpr;
    ctx.strokeStyle = pen ? "#8FE0B9" : strong ? "#F0A59A" : phone ? "#F4D58D" : "rgba(139,227,240,.45)";
    const x = X(o.box.x + o.box.w), y = Y(o.box.y), w = o.box.w * W, h = o.box.h * H;
    ctx.strokeRect(x, y, w, h);
    const label = `${o.label} ${pct(o.score)}`;
    const ly = y >= 18 * dpr ? y - 18 * dpr : y;
    ctx.fillStyle = "rgba(10,13,20,.75)"; ctx.fillRect(x, ly, ctx.measureText(label).width + 10 * dpr, 18 * dpr);
    ctx.fillStyle = ctx.strokeStyle; ctx.fillText(label, x + 5 * dpr, ly + 13 * dpr);
  }
  if (pose) {
    ctx.lineWidth = 2 * dpr; ctx.strokeStyle = "rgba(143,224,185,.55)";
    for (const [a, b] of POSE_EDGES) {
      const p = pose[a], q = pose[b];
      if ((p.visibility ?? 1) < 0.5 || (q.visibility ?? 1) < 0.5) continue;
      ctx.beginPath(); ctx.moveTo(X(p.x), Y(p.y)); ctx.lineTo(X(q.x), Y(q.y)); ctx.stroke();
    }
  }
  ctx.fillStyle = "#A99BE6";
  for (const hand of hands) for (const p of hand) { ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), 2.5 * dpr, 0, 7); ctx.fill(); }
}

// ---------- UI ----------
// Live numbers: meters, countdown to a check-in, raw signals and detected objects.
let frames = 0, fpsAt = performance.now();
function renderDetail(s, objects, z) {
  const now = performance.now();
  if (now - fpsAt >= 1000) { $("fps").textContent = `${(frames * 1000 / (now - fpsAt)).toFixed(1)} fps · ${delegate}`; frames = 0; fpsAt = now; }
  const att = s.attention, f = s.face;
  const attention = att ? att.attention : 1;
  $("attnBar").style.width = pct(attention); $("attnNum").textContent = pct(attention);
  $("phoneBar").style.width = pct(s.confidence || 0); $("phoneNum").textContent = pct(s.confidence || 0);
  $("sigCal").textContent = zone ? `Done · ${new Date(zone.at).toLocaleDateString()}` : z ? "Rough guess (calibrate!)" : "Waiting for your face";
  $("sigPitch").textContent = f ? `${f.pitch.toFixed(0)}°${z ? ` (focus ≤ ${z.pitch.max.toFixed(0)}°)` : ""}` : "No face";
  $("sigYaw").textContent = f ? `${f.yaw.toFixed(0)}°` : "–";
  $("sigGaze").textContent = f ? `${f.gazeV.toFixed(2)}${z ? ` (focus ≤ ${z.gazeV.max.toFixed(2)})` : ""}` : "–";
  $("sigNeck").textContent = att?.parts ? (att.parts.neck > 0.05 ? "Dropping" : "Normal") : s.headDown ? "Dropping" : "–";
  $("sigPhone").textContent = s.phone ? pct(s.phone.score) : "Not seen";
  $("sigHeld").textContent = s.phone ? (s.held ? "Yes" : "No") : "–";
  $("sigWriting").textContent = s.writing ? "Yes (not counted)" : "No";
  $("sigReason").textContent = att?.parts
    ? s.writing && !s.kind ? "Writing notes: pen in hand on the desk, so looking down doesn't count."
    : `${s.kind === "phone" ? "Phone use" : s.kind === "drift" ? "Head down" : att.label}: head ${pct(att.parts.head)} + eyes ${pct(att.parts.eyes)} + neck ${pct(att.parts.neck)} + phone ${pct(att.parts.phone)} = ${pct(s.confidence || 0)}`
    : s.reason || "";
  const list = objects.filter((o) => o.score >= 0.3).slice(0, 6);
  $("objects").replaceChildren(...(list.length ? list.map((o) => {
    const li = document.createElement("li"); li.className = isPhone(o) ? "phone" : "";
    li.append(Object.assign(document.createElement("span"), { textContent: o.label }), Object.assign(document.createElement("span"), { className: "num", textContent: pct(o.score) }));
    return li;
  }) : [Object.assign(document.createElement("li"), { className: "muted", textContent: "Nothing above 30%." })]));
  renderTimer();
}
function renderTimer() {
  const slow = settings.sensitivity <= 1;
  const need = Math.max(settings.sustainSeconds, machine.kind === "drift" && slow ? 7 : 0);
  let p = 0, text = `A check-in fires after ${settings.sustainSeconds}s of phone use or ${slow ? Math.max(settings.sustainSeconds, 7) : settings.sustainSeconds}s of head-down.`;
  if (machine.state === STATES.POSSIBLE) {
    const el = (Date.now() - machine.since) / 1000;
    p = Math.min(1, el / need);
    text = `${machine.kind === "drift" ? "Head down" : "Phone use"} for ${el.toFixed(1)}s of ${need}s.`;
  } else if (machine.state === STATES.COOLDOWN || machine.state === STATES.DETECTED) {
    p = 1; text = `Check-in sent. No more for ${machine.cooldownRemaining()}s.`;
  }
  $("persist").style.width = pct(p); $("persistNum").textContent = pct(p);
  $("persistText").textContent = text;
}

function renderSignals(signal) {
  let status = "focused";
  let label = "Monitoring";
  let sub = "Work in any tab. Keep this camera tab open.";
  if (!calib && (machine.state === STATES.POSSIBLE || signal.engaged) && machine.state !== STATES.DETECTED && machine.state !== STATES.COOLDOWN) {
    status = "phone";
    label = signal.kind === "phone" ? "Distracted · phone" : `Distracted · ${(signal.attention?.label || "head down").toLowerCase()}`;
    const left = machine.state === STATES.POSSIBLE ? Math.max(0, settings.sustainSeconds - (Date.now() - machine.since) / 1000) : settings.sustainSeconds;
    sub = `Check-in in ${left.toFixed(1)}s unless you look back.`;
  } else if (calib || (!zone && settings.useFace)) {
    status = "calibrating";
    label = calib ? "Calibrating" : "Calibrate your screen";
    sub = calib ? "Follow the dot with your eyes." : "Watching with a rough guess. Follow a dot for about 15 seconds so it's accurate for your setup.";
  } else if (machine.state === STATES.DETECTED || machine.state === STATES.COOLDOWN) {
    if (signal.engaged) { status = "phone"; label = "Still distracted"; sub = `Check-in sent. Next one in ${machine.cooldownRemaining()}s if it continues.`; }
    else { label = "Check-in sent"; sub = "Return to your task when you’re ready."; }
  } else if (signal.writing) {
    label = "Writing notes";
    sub = "Pen and page in view. Looking down to write doesn't count as distracted.";
  } else if (!signal.face && settings.useFace) {
    status = "away";
    label = "Move into frame";
    sub = "Vision works best when your face is in view.";
  }
  $("statusCard").dataset.status = status;
  if ($("statusLabel").textContent !== label) $("statusLabel").textContent = label;
  if ($("statusSub").textContent !== sub) $("statusSub").textContent = sub;
}

function renderState(state = machine.state, line) {
  $("statePill").dataset.state = state;
  $("stateText").textContent = STATE_LABEL[state] || state;
  const live = machine.running;
  $("startBtn").hidden = live || state === STATES.PAUSED || state === "loading";
  $("pauseBtn").hidden = setupOnly || !live;
  $("calibrateBtn").hidden = setupOnly || state === "loading";
  $("calibrateBtn").textContent = zone ? "Recalibrate" : "Calibrate";
  $("resumeBtn").hidden = setupOnly || state !== STATES.PAUSED;
  $("stopBtn").hidden = setupOnly || !(live || state === STATES.PAUSED);
  $("startBtn").textContent = state === STATES.ERROR ? "Try again" : setupOnly ? "Begin calibration" : "Turn on camera";
  const lines = {
    inactive: "Bodi Vision is off. The camera is off.",
    monitoring: zone ? "Watching. Keep this tab open; you can switch tabs." : "Next: Calibrate your screen.",
    possible_distraction: "Checking for sustained distraction…",
    distraction_detected: "Gentle check-in sent.",
    cooldown: "Check-in sent. Bodi will stay quiet for a bit.",
    paused: "Paused. The camera is off until you resume.",
    error: machine.error || "Something went wrong.",
    loading: "Starting camera and loading on-device models…",
  };
  $("statusLine").textContent = line || (setupOnly ? (live ? "Follow the dot." : "Calibration stays on this device.") : lines[state]) || "";
  if (!live) {
    $("statusCard").dataset.status = "off";
    $("statusLabel").textContent = state === "loading" ? "Starting…" : "Camera off";
    $("statusSub").textContent = state === "loading" ? "Loading the on-device models." : "Turn on the camera and follow the calibration prompt.";
  }
  if (state !== STATES.ERROR && state !== "loading") $("errorCard").hidden = true;
  if (!setupOnly) send({ type: "vision:status", active: live, state });
}

machine.on((ev) => {
  if (ev.type === "state") renderState(ev.state);
  if (ev.type === "trigger") onTrigger(ev);
});

async function onTrigger(ev) {
  $("nudgeText").textContent = ev.kind === "drift" ? "Head up! Ready to get back to your task?" : "Phone down? Ready to get back to your task?";
  $("nudge").hidden = false;
  $("sendLine").hidden = false;
  $("sendLine").dataset.tone = "";
  $("sendLine").textContent = "Sending check-in to Bodi…";
  const r = await send({ type: "vision:trigger", confidence: ev.confidence, duration: ev.duration, kind: ev.kind, settings: { notify: settings.notify, sendEvents: settings.sendEvents } });
  const d = r?.data || r || {};
  const what = d.type === "attention_drift" ? "Head down" : "Phone";
  const when = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const why = {
    not_paired: "not sent: this extension isn't paired with a Bodi session",
    unpaired: "not sent: the pairing expired, so pair again",
    queued: "couldn't reach Bodi's server, so it will retry",
    events_off: "not sent: \"Send to Bodi\" is off in settings",
  };
  const text = {
    sent: "Bodi texted you",
    failed: `Bodi's server tried to text you, but it failed${d.detail ? ` (${d.detail})` : ""}`,
    simulated: d.detail === "no_verified_phone" ? "Bodi got it, but no phone is connected to this session, so no text" : "Bodi got it, but live texting is turned off on the server",
    held: `Bodi got it, but held the text back (${d.detail || "cooldown"})`,
  };
  const msg = d.ok ? (text[d.text] || "Bodi's server got it") : (why[d.reason] || `not sent (${d.reason || "unknown error"})`);
  $("sendLine").dataset.tone = d.ok && d.text === "sent" ? "ok" : d.ok ? "warn" : "bad";
  $("sendLine").textContent = `${when} · ${what} check-in: ${msg}.`;
  return r;
}
$("nudgeOk").addEventListener("click", () => { $("nudge").hidden = true; });
$("nudgeWork").addEventListener("click", () => { $("nudge").hidden = true; });

function fail(title, body) {
  calib?.cancel();
  stopCalibration();
  releaseCamera(); stopTicker();
  machine.fail(body || title);
  $("errorTitle").textContent = title; $("errorBody").textContent = body || "";
  $("errorCard").hidden = false;
}

// ---------- calibration ----------
// 1) look at the camera, 2) follow a dot to the screen's centre, corners and bottom edge.
// The range of head angle and gaze you use while looking at your own screen becomes your focus zone.
const CALIB_STEPS = [
  { id: "camera", title: "Look at your camera", sub: "Sit the way you normally work.", ms: 2500 },
  { id: "center", x: 0.5, y: 0.5, ms: 1800 },
  { id: "tl", x: 0.06, y: 0.08, ms: 1800 },
  { id: "tr", x: 0.94, y: 0.08, ms: 1800 },
  { id: "br", x: 0.94, y: 0.92, ms: 1800 },
  { id: "bc", x: 0.5, y: 0.95, ms: 1800 },
  { id: "bl", x: 0.06, y: 0.92, ms: 1800 },
];
async function startCalibration() {
  if (!machine.running || calib) return;
  machine.start(Date.now());
  const rec = new CalibrationRecorder();
  let step = 0, stepAt = Date.now(), noFace = 0, cancelled = false;
  calib = {
    onFace(m) {
      const s = CALIB_STEPS[step];
      if (!s) return;
      if (!m) { noFace++; return; }
      if (Date.now() - stepAt > 600) rec.add(m, s.id); // let the eyes settle on the target first
    },
    cancel() { cancelled = true; },
  };
  $("calib").hidden = false;

  const total = CALIB_STEPS.reduce((a, s) => a + s.ms, 0);
  let done = 0;
  for (step = 0; step < CALIB_STEPS.length && !cancelled; step++) {
    const s = CALIB_STEPS[step];
    stepAt = Date.now();
    const dot = $("calibDot");
    if (s.x === undefined) { $("calib").classList.remove("dotmode"); dot.style.opacity = 0; $("calibTitle").textContent = s.title; $("calibSub").textContent = s.sub; }
    else { $("calib").classList.add("dotmode"); dot.style.opacity = 1; dot.style.left = `${s.x * 100}%`; dot.style.top = `${s.y * 100}%`; $("calibTitle").textContent = "Follow the dot with your eyes"; $("calibSub").textContent = "Move your head naturally, like you're reading that part of the screen."; }
    await new Promise((r) => { const t0 = Date.now(); const iv = setInterval(() => { $("calibBar").style.width = pct(Math.min(1, (done + Date.now() - t0) / total)); if (cancelled || Date.now() - t0 >= s.ms) { clearInterval(iv); r(); } }, 50); });
    done += s.ms;
  }
  const z = cancelled ? null : rec.build();
  stopCalibration();
  if (setupOnly) stop();
  if (cancelled) return;
  if (!z) {
    $("statusLine").textContent = noFace > rec.count ? "Calibration failed: Bodi couldn't see your face. Make sure your face is lit and in frame, then try again." : "Calibration needs a few more seconds of your face in view. Try again.";
    return;
  }
  zone = z;
  store.set({ visionCalibration: z });
  memory.reset();
  provisionalSamples = [];
  if (hasExtension()) void bridge("vision_calibrated", {}, 3000);
  try { await fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ eventId: crypto.randomUUID(), type: "vision_calibrated", occurredAt: new Date().toISOString(), data: {} }) }); } catch { /* best effort */ }
  renderState(machine.state, "Calibration saved. Bodi is watching for distractions now.");
}
function stopCalibration() {
  if (!calib) return;
  calib = null;
  $("calib").hidden = true;
}
$("calibrateBtn").addEventListener("click", async () => {
  if (!machine.running) await start();
  if (machine.running) await startCalibration();
});
$("calibCancel").addEventListener("click", () => { calib?.cancel(); });

// ---------- controls ----------
async function start() {
  if (machine.running) return;
  renderState("loading");
  $("errorCard").hidden = true;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error("This browser cannot access a camera."), { name: "NotFoundError" });
    await openCamera();
  } catch (e) { const [t, b] = cameraError(e); fail(t, b); return; }
  try { await loadModels(); }
  catch (e) { console.error(e); fail("Couldn't load the on-device models", String(e?.message || e)); return; }
  memory.reset(); provisionalSamples = [];
  machine.start(Date.now());
  startTicker();
}
async function pause() {
  if (!machine.running) return;
  calib?.cancel();
  stopCalibration(); stopTicker(); releaseCamera();
  machine.pause();
}
async function resume() {
  if (machine.state !== STATES.PAUSED) { if (!machine.running) await start(); return; }
  renderState("loading");
  try { await openCamera(); } catch (e) { const [t, b] = cameraError(e); fail(t, b); return; }
  memory.reset();
  machine.resume(Date.now());
  startTicker();
}
function stop() {
  calib?.cancel();
  stopCalibration(); stopTicker(); releaseCamera();
  machine.stop();
  $("nudge").hidden = true;
}

async function startFromButton() {
  await start();
  if (machine.running && (calibrateFirst || !zone)) await startCalibration();
}
$("startBtn").addEventListener("click", startFromButton);
$("retryBtn").addEventListener("click", startFromButton);
$("pauseBtn").addEventListener("click", pause);
$("resumeBtn").addEventListener("click", resume);
$("stopBtn").addEventListener("click", stop);

// The extension pauses Vision for a break and brings it back afterwards.
addEventListener("message", (e) => {
  if (unmounted || e.source !== window || e.origin !== location.origin || e.data?.source !== "bodi-extension" || e.data.type !== "vision_control") return;
  const resumeOrStart = () => (machine.state === STATES.PAUSED ? resume() : machine.running ? undefined : start());
  ({ start, pause, resume: resumeOrStart, stop }[e.data.action] || (() => {}))();
});

navigator.mediaDevices?.addEventListener?.("devicechange", async () => {
  if (machine.state === STATES.ERROR) $("statusLine").textContent = "Camera list changed. Try again when your camera is connected.";
});
// Leaving /vision inside the app (no page unload): turn the camera off and stop this copy.
let unmounted = false;
addEventListener("bodi-vision-unmount", () => {
  unmounted = true;
  stop();
  ticker?.terminate(); ticker = null;
  send({ type: "vision:status", active: false, state: "inactive" });
}, { once: true });
window.addEventListener("pagehide", () => { releaseCamera(); if (!setupOnly) send({ type: "vision:status", active: false, state: "inactive" }); });
// Housekeeping clock: advances detected → cooldown → monitoring, and drops a pending
// timer if frames stop arriving. It never feeds a positive signal.
setInterval(() => {
  if (!machine.running) return;
  const stale = !lastSignal || Date.now() - lastSignal.t > 2000;
  if (machine.state === STATES.DETECTED || machine.state === STATES.COOLDOWN || (machine.state === STATES.POSSIBLE && stale)) {
    machine.update({ engaged: false, confidence: 0, reason: "no recent frames" }, Date.now());
  }
}, 1000);
document.addEventListener("visibilitychange", () => { if (document.hidden) clearOverlay(); });

// Test hook: expose read-only state for automated checks.
window.__bodiVision = { get state() { return machine.state; }, get signal() { return lastSignal; }, get objects() { return lastObjects; }, get face() { return lastFace; }, get zone() { return zone; }, get delegate() { return delegate; }, machine, settings: () => settings, startCalibration };

renderState(STATES.INACTIVE);
// Calibrated in another tab: use it here too.
addEventListener("storage", (e) => {
  if (e.key !== "bodi.visionCalibration") return;
  let saved = null; try { saved = JSON.parse(e.newValue || "null"); } catch { /* ignore */ }
  zone = [2, 3].includes(saved?.version) ? saved : null;
  memory.reset();
  provisionalSamples = [];
});
if (params.has("autostart")) start();
document.documentElement.dataset.visionReady = "1";
