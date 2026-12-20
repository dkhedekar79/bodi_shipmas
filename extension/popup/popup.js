import { SITE_URL } from "../lib/api.js";
import { sendToBodi as bg } from "../shared/runtime.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
// Focus Studio and Settings live on the website now.
if (params.has("welcome") || params.has("studio")) location.replace(new URL("/lockin", SITE_URL).href);

let session;
let ready = false;
let busy = false;

$("dashboard").href = new URL("/dashboard", SITE_URL).href;
$("settings").href = new URL("/account#blocking", SITE_URL).href;

function showError(message) {
  $("error").textContent = message;
  $("error").hidden = !message;
}

function renderTimer() {
  if ($("paired").hidden) return;
  const end = Date.parse(session.endsAt);
  const remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000));
  const minutes = Math.floor(remaining / 60);
  const seconds = String(remaining % 60).padStart(2, "0");
  const time = Number.isFinite(end) ? `${String(minutes).padStart(2, "0")}:${seconds}` : "–:––";
  if ($("time").textContent !== time) $("time").textContent = time;

  const total = session.duration * 60;
  const focusProgress = Number.isFinite(remaining) && total > 0 ? Math.min(100, remaining / total * 100) : 0;
  $("progress").setAttribute("stroke-dasharray", session.status === "break" ? "100 100" : `${focusProgress} 100`);
}

function render(pairing) {
  ready = true;
  session = pairing?.session;
  const onBreak = session?.status === "break";
  const running = session?.status === "active" || onBreak;
  $("setup").hidden = running;
  $("pairing").hidden = Boolean(pairing);
  $("paired").hidden = !running;
  if (!running) return;

  $("paired").dataset.break = String(onBreak);
  $("breakBtn").hidden = onBreak;
  const phase = onBreak ? "On a break" : "Locked in";
  if ($("phase").textContent !== phase) $("phase").textContent = phase;
  const task = session.task || "Focus session";
  $("sessionTask").textContent = task;
  $("sessionTask").title = task;
  renderTimer();
}

async function act(message, failure) {
  if (busy) return;
  busy = true;
  showError("");
  const buttons = ["startBtn", "pairBtn", "breakBtn", "stopSession"].map($);
  for (const button of buttons) button.disabled = true;
  const result = await bg(message);
  busy = false;
  for (const button of buttons) button.disabled = false;

  if (result?.ok && result.data?.ok !== false) return;
  if (result?.data?.reason === "queued") showError("Saved. Bodi will update when it reconnects.");
  else if (result?.error === "network") showError("Couldn’t reach Bodi. Check your connection.");
  else if (["invalid_pairing_code", "pairing_code_invalid_or_expired"].includes(result?.error)) {
    showError("Code invalid or expired. Get a new one on the website.");
  } else showError(failure);
}

$("startForm").addEventListener("submit", (event) => {
  event.preventDefault();
  act({ type: "start-session", task: $("task").value, duration: Number($("dur").value) }, "Couldn’t start the timer.");
});

$("pairForm").addEventListener("submit", (event) => {
  event.preventDefault();
  act({ type: "pair", code: $("code").value.trim() }, "Couldn’t pair this browser.");
});

$("breakBtn").addEventListener("click", () => {
  act({ type: "session-event", eventType: "break_started", data: { duration: 5 } }, "Couldn’t start a break.");
});

$("stopSession").addEventListener("click", () => {
  act({ type: "session-event", eventType: "session_stopped" }, "Couldn’t end the session.");
});

$("openStudio").addEventListener("click", async () => {
  const result = await bg({ type: "open-studio" });
  if (result?.ok) window.close();
  else showError("Couldn’t open Focus Studio.");
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.pairing) render(changes.pairing.newValue);
});
chrome.storage.local.get("pairing").then(({ pairing }) => {
  if (!ready) render(pairing);
}, () => showError("Reopen Bodi to reconnect."));
setInterval(renderTimer, 250);

// Bodi is waiting for an OK to close tabs.
let approvalId = null;
function renderApproval(a) {
  approvalId = a?.id && a.expiresAt > Date.now() ? a.id : null;
  $("approval").hidden = !approvalId;
  if (approvalId) $("approvalText").textContent = a.text;
}
async function answer(approved) {
  if (!approvalId) return;
  const id = approvalId;
  renderApproval(null);
  await bg({ type: "approval:answer", id, approved });
}
$("approveBtn").addEventListener("click", () => void answer(true));
$("keepBtn").addEventListener("click", () => void answer(false));
chrome.runtime.onMessage.addListener((msg) => { if (msg?.type === "bodi:approval") renderApproval(msg.approval); });
bg({ type: "approval:get" }).then((r) => { if (r?.ok) renderApproval(r.data); });
bg({ type: "refresh" });
