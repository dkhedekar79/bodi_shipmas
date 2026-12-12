// Bodi Vision page: camera, local MediaPipe inference, overlay, and UI.
// Everything runs on-device. Frames are processed in memory and dropped; nothing is stored or uploaded.
import { FilesetResolver, ObjectDetector, PoseLandmarker, HandLandmarker } from "../vendor/mediapipe/vision_bundle.mjs";
import { analyzeFrame, DistractionMachine, FrameMemory, STATES, DEFAULT_SETTINGS, sanitizeSettings, normaliseDetection, isPhone } from "./engine.js";

const $ = (id) => document.getElementById(id);
const url = (p) => chrome.runtime.getURL(p);
const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => null);

const STATE_LABEL = {
  inactive: "Inactive", monitoring: "Monitoring", possible_distraction: "Possible distraction",
  distraction_detected: "Check-in sent", cooldown: "Cooldown", paused: "Paused", error: "Error", loading: "Starting",
};

// ---------- settings ----------
let settings = sanitizeSettings((await chrome.storage.local.get("visionSettings")).visionSettings);
const machine = new DistractionMachine(settings);
const memory = new FrameMemory();

function renderSettings() {
  const f = $("settings");
  for (const [k, v] of Object.entries(settings)) {
    const el = f.elements[k];
    if (!el) continue;
    if (el.type === "checkbox") el.checked = !!v; else el.value = v;
    const out = $(k + "Out");
    if (out) out.textContent = k === "confidence" ? `${Math.round(v * 100)}%` : String(v);
  }
  $("persistText").textContent = `Needs ${settings.sustainSeconds} s of possible phone use before a nudge.`;
}
async function saveSettings(patch) {
  settings = sanitizeSettings({ ...settings, ...patch });
  machine.setSettings(settings);
  await chrome.storage.local.set({ visionSettings: settings });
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
let fileset = null, detector = null, poseLm = null, handLm = null, delegate = "GPU";
async function create(Task, opts) {
  try {
    const t = await Task.createFromOptions(fileset, { ...opts, baseOptions: { ...opts.baseOptions, delegate } });
    return t;
  } catch (e) {
    if (delegate === "GPU") { console.warn("GPU delegate failed, using CPU", e); delegate = "CPU"; return Task.createFromOptions(fileset, { ...opts, baseOptions: { ...opts.baseOptions, delegate } }); }
    throw e;
  }
}
async function loadModels() {
  fileset ??= await FilesetResolver.forVisionTasks(url("vendor/mediapipe/wasm"));
  detector ??= await create(ObjectDetector, { baseOptions: { modelAssetPath: url("models/efficientdet_lite0.tflite") }, runningMode: "VIDEO", scoreThreshold: 0.35, maxResults: 6 });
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
  stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15, max: 30 } } });
  const track = stream.getVideoTracks()[0];
  track.addEventListener("ended", () => { if (running()) fail("Camera disconnected", "The camera stopped sending video. Reconnect it, then try again."); });
  video.srcObject = stream;
  await video.play().catch(() => {});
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
let ticker = null, busy = false, lastTs = 0, frames = 0, fpsAt = performance.now(), lastSignal = null, lastObjects = [];
const running = () => machine.running;

function startTicker() {
  ticker ??= new Worker(url("vision/ticker.js"));
  ticker.onmessage = () => step();
  ticker.postMessage({ interval: 1000 / settings.fps });
}
function stopTicker() { ticker?.postMessage({ interval: 0 }); }

async function step() {
  if (busy || !running() || !source || !detector) return;
  const frame = source.take();
  if (!frame) return;
  busy = true;
  try {
    const w = frame.displayWidth || frame.videoWidth, h = frame.displayHeight || frame.videoHeight;
    const ts = Math.max(performance.now(), lastTs + 1); lastTs = ts;
    const objects = detector.detectForVideo(frame, ts).detections.map((d) => normaliseDetection(d, w, h)).filter(Boolean);
    const phoneSeen = objects.some((o) => isPhone(o) && o.score >= settings.confidence);
    let pose = null, hands = [];
    if (settings.usePose) {
      if (!poseLm) await loadModels();
      pose = poseLm.detectForVideo(frame, ts).landmarks?.[0] || null;
    }
    if (settings.useHands && phoneSeen) hands = (await ensureHands()).detectForVideo(frame, ts).landmarks || [];
    const signal = analyzeFrame({ objects, pose, hands, t: Date.now() }, settings, memory);
    machine.update(signal, Date.now());
    lastSignal = signal; lastObjects = objects;
    frames++;
    if (!document.hidden) { draw(objects, pose, hands, signal); renderSignals(signal, objects); }
  } catch (e) {
    console.error("inference failed", e);
  } finally {
    if (frame && frame !== video) frame.close();
    busy = false;
  }
  const now = performance.now();
  if (now - fpsAt >= 1000) { $("fps").textContent = `${(frames * 1000 / (now - fpsAt)).toFixed(1)} fps · ${delegate}`; frames = 0; fpsAt = now; }
}

// ---------- drawing (mirrored to match the preview) ----------
const canvas = $("overlay"), ctx = canvas.getContext("2d");
const POSE_EDGES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [15, 17], [15, 19], [15, 21], [16, 18], [16, 20], [16, 22], [11, 23], [12, 24], [0, 7], [0, 8]];
function clearOverlay() { ctx.clearRect(0, 0, canvas.width, canvas.height); }
function draw(objects, pose, hands, signal) {
  const r = canvas.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  if (canvas.width !== Math.round(r.width * dpr)) { canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr); }
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  if (!settings.showLandmarks) return;
  const X = (x) => (1 - x) * W, Y = (y) => y * H;
  ctx.lineWidth = 2 * dpr; ctx.font = `${12 * dpr}px "Mona Sans", system-ui`;
  for (const o of objects) {
    const phone = isPhone(o), strong = phone && o.score >= settings.confidence;
    if (!phone && o.score < 0.5) continue;
    ctx.strokeStyle = strong ? (signal.engaged ? "#F0A59A" : "#F4D58D") : "rgba(139,227,240,.55)";
    const x = X(o.box.x + o.box.w), y = Y(o.box.y), w = o.box.w * W, h = o.box.h * H;
    ctx.strokeRect(x, y, w, h);
    const label = `${o.label} ${Math.round(o.score * 100)}%`;
    const ly = y >= 18 * dpr ? y - 18 * dpr : y; // keep the label inside the frame
    ctx.fillStyle = "rgba(10,13,20,.75)"; ctx.fillRect(x, ly, ctx.measureText(label).width + 10 * dpr, 18 * dpr);
    ctx.fillStyle = ctx.strokeStyle; ctx.fillText(label, x + 5 * dpr, ly + 13 * dpr);
  }
  if (pose) {
    ctx.strokeStyle = "rgba(143,224,185,.8)";
    for (const [a, b] of POSE_EDGES) {
      const p = pose[a], q = pose[b];
      if ((p.visibility ?? 1) < 0.5 || (q.visibility ?? 1) < 0.5) continue;
      ctx.beginPath(); ctx.moveTo(X(p.x), Y(p.y)); ctx.lineTo(X(q.x), Y(q.y)); ctx.stroke();
    }
    ctx.fillStyle = signal.headDown ? "#F4D58D" : "#8FE0B9";
    for (const i of [0, 7, 8, 11, 12, 15, 16]) { const p = pose[i]; if ((p.visibility ?? 1) >= 0.5) { ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), 4 * dpr, 0, 7); ctx.fill(); } }
  }
  ctx.fillStyle = "#A99BE6";
  for (const hand of hands) for (const p of hand) { ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), 2.5 * dpr, 0, 7); ctx.fill(); }
}

// ---------- UI ----------
const yes = (b) => (b ? "Yes" : "No");
function renderSignals(s, objects) {
  $("sigPhone").textContent = s.phone ? `${Math.round(s.confidence * 100)}%` : "Not seen";
  $("sigHeld").textContent = s.phone ? yes(s.held) : "–";
  $("sigHead").textContent = !s.head ? (settings.usePose ? "Not visible" : "Off") : s.head.baseline === null ? "Calibrating…" : s.headDown ? "Looking down" : "Upright";
  $("sigStationary").textContent = s.phone ? yes(s.stationary) : "–";
  $("sigMotion").textContent = s.head ? (s.motion > 0.02 ? "Moving" : s.motion > 0.006 ? "Some" : "Still") : "–";
  $("sigReason").textContent = s.reason[0].toUpperCase() + s.reason.slice(1) + ".";
  const list = objects.filter((o) => o.score >= 0.4).slice(0, 6);
  $("objects").innerHTML = "";
  if (!list.length) $("objects").innerHTML = '<li class="muted">Nothing above 40%.</li>';
  for (const o of list) {
    const li = document.createElement("li");
    li.className = isPhone(o) ? "phone" : "";
    li.append(Object.assign(document.createElement("span"), { textContent: o.label }), Object.assign(document.createElement("span"), { className: "num", textContent: `${Math.round(o.score * 100)}%` }));
    $("objects").append(li);
  }
  renderTimer();
}
function renderTimer() {
  let pct = 0, text = `Needs ${settings.sustainSeconds} s of possible phone use before a nudge.`;
  if (machine.state === STATES.POSSIBLE) {
    const el = (Date.now() - machine.since) / 1000;
    pct = Math.min(100, (el / settings.sustainSeconds) * 100);
    text = `Possible phone use for ${el.toFixed(1)} s of ${settings.sustainSeconds} s.`;
  } else if (machine.state === STATES.COOLDOWN || machine.state === STATES.DETECTED) {
    pct = 100; text = `Cooldown: no more nudges for ${machine.cooldownRemaining()} s.`;
  }
  $("persist").style.width = pct + "%";
  $("persistText").textContent = text;
}

function renderState(state = machine.state, line) {
  $("statePill").dataset.state = state;
  $("stateText").textContent = STATE_LABEL[state] || state;
  const live = machine.running;
  $("startBtn").hidden = live || state === STATES.PAUSED || state === "loading";
  $("pauseBtn").hidden = !live;
  $("resumeBtn").hidden = state !== STATES.PAUSED;
  $("stopBtn").hidden = !(live || state === STATES.PAUSED);
  $("startBtn").textContent = state === STATES.ERROR ? "Try again" : "Start monitoring";
  const lines = {
    inactive: "Bodi Vision is off. The camera is off.",
    monitoring: "Watching for a phone in hand. Keep this tab open; you can switch tabs.",
    possible_distraction: "Possible phone use. Waiting to see if it continues…",
    distraction_detected: "Gentle check-in sent.",
    cooldown: "Check-in sent. Bodi will stay quiet for a bit.",
    paused: "Paused. The camera is off until you resume.",
    error: machine.error || "Something went wrong.",
    loading: "Starting camera and loading on-device models…",
  };
  $("statusLine").textContent = line || lines[state] || "";
  if (state !== STATES.ERROR && state !== "loading") $("errorCard").hidden = true;
  send({ type: "vision:status", active: live, state });
}

machine.on((ev) => {
  if (ev.type === "state") renderState(ev.state);
  if (ev.type === "trigger") onTrigger(ev);
});

async function onTrigger(ev) {
  $("nudge").hidden = false;
  const r = await send({ type: "vision:trigger", confidence: ev.confidence, duration: ev.duration, settings: { notify: settings.notify, sendEvents: settings.sendEvents } });
  renderLog();
  return r;
}
$("nudgeOk").addEventListener("click", () => { $("nudge").hidden = true; });
$("nudgeWork").addEventListener("click", () => { $("nudge").hidden = true; });

async function renderLog() {
  const log = (await chrome.storage.local.get("visionLog")).visionLog || [];
  const ul = $("log"); ul.innerHTML = "";
  if (!log.length) { ul.innerHTML = '<li class="muted">None yet.</li>'; return; }
  for (const e of log.slice(0, 6)) {
    const li = document.createElement("li");
    const when = new Date(e.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    li.append(Object.assign(document.createElement("span"), { textContent: `${when} · ${Math.round(e.confidence * 100)}% · ${e.duration}s` }),
      Object.assign(document.createElement("span"), { className: "muted", textContent: e.sent ? "sent to Bodi" : e.reason === "not_paired" ? "local only" : e.reason === "events_off" ? "local only" : "queued" }));
    ul.append(li);
  }
}

async function renderPairing() {
  const r = await send({ type: "state" });
  const p = r?.data?.pairing;
  const el = $("pairStatus");
  el.innerHTML = "";
  const dot = Object.assign(document.createElement("span"), { className: "dot " + (p ? "on" : "") });
  const text = document.createElement("span");
  text.textContent = p ? `Paired · ${p.session?.task || "Bodi session"}` : "Not paired: nudges stay on this computer";
  el.append(dot, text);
}

function fail(title, body) {
  releaseCamera(); stopTicker();
  machine.fail(body || title);
  $("errorTitle").textContent = title; $("errorBody").textContent = body || "";
  $("errorCard").hidden = false;
}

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
  memory.reset();
  machine.start(Date.now());
  startTicker();
}
async function pause() {
  if (!machine.running) return;
  stopTicker(); releaseCamera();
  machine.pause();
}
async function resume() {
  if (machine.state !== STATES.PAUSED) return;
  renderState("loading");
  try { await openCamera(); } catch (e) { const [t, b] = cameraError(e); fail(t, b); return; }
  memory.reset();
  machine.resume(Date.now());
  startTicker();
}
function stop() {
  stopTicker(); releaseCamera();
  machine.stop();
  $("nudge").hidden = true;
}

$("startBtn").addEventListener("click", start);
$("retryBtn").addEventListener("click", start);
$("pauseBtn").addEventListener("click", pause);
$("resumeBtn").addEventListener("click", resume);
$("stopBtn").addEventListener("click", stop);

// Popup controls
chrome.runtime.onMessage.addListener((msg, _s, reply) => {
  if (msg?.type !== "vision:control") return false;
  ({ start, pause, resume, stop }[msg.action] || (() => {}))();
  reply({ ok: true, state: machine.state });
  return false;
});

navigator.mediaDevices?.addEventListener?.("devicechange", async () => {
  if (machine.state === STATES.ERROR) $("statusLine").textContent = "Camera list changed. Try again when your camera is connected.";
});
window.addEventListener("pagehide", () => { releaseCamera(); send({ type: "vision:status", active: false, state: "inactive" }); });
// Housekeeping clock: advances detected → cooldown → monitoring, and drops a pending
// timer if frames stop arriving. It never feeds a positive signal.
setInterval(() => {
  if (!machine.running) return;
  const stale = !lastSignal || Date.now() - lastSignal.t > 2000;
  if (machine.state === STATES.DETECTED || machine.state === STATES.COOLDOWN || (machine.state === STATES.POSSIBLE && stale)) {
    machine.update({ engaged: false, confidence: 0, reason: "no recent frames" }, Date.now());
  }
  if (!document.hidden) renderTimer();
}, 1000);
document.addEventListener("visibilitychange", () => { if (document.hidden) clearOverlay(); });

// Test hook: expose read-only state for automated checks.
window.__bodiVision = { get state() { return machine.state; }, get signal() { return lastSignal; }, get objects() { return lastObjects; }, get delegate() { return delegate; }, machine, settings: () => settings };

renderState(STATES.INACTIVE);
renderLog();
renderPairing();
if (new URLSearchParams(location.search).has("autostart")) start();
