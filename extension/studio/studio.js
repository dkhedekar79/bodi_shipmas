// Bodi Focus Studio: the full-tab home for a focus session. State lives in the service worker;
// this page reads it, renders it, and sends the same messages the popup does.
const $ = (id) => document.getElementById(id);
const bg = (msg) => chrome.runtime.sendMessage(msg).catch(() => null);
const BREAK_MIN = 5;
const RING = 2 * Math.PI * 98;

let ses = null, conns = null, minutes = 25;

const sentence = (t) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t ? t[0].toUpperCase() + t.slice(1) : "Focus session"; };
const clock = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const p = (n) => String(n).padStart(2, "0");
  return h ? `${h}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
};
const at = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const missingRoute = (rq) => {
  if (rq?.status !== 404) return null;
  const u = new URL(rq.url);
  return `Bodi’s server couldn’t find ${rq.method} ${u.pathname} (HTTP 404). Check the deployment at ${u.host}.`;
};
const show = (id) => { for (const s of ["loading", "setup", "live"]) $(s).hidden = s !== id; };
const tone = (el, t) => { el.dataset.tone = t; };

// ---------- main render ----------
async function render() {
  const r = await bg({ type: "state" });
  const s = r?.data;
  if (!s) return;
  const p = s.pairing;
  $("unpair").hidden = !p;
  if (!p) { ses = null; show("setup"); return; }
  ses = p.session || {};
  conns = p.connections || {};
  show("live");
  $("heroTask").textContent = sentence(ses.task);
  const plan = p.plan?.outline || [];
  $("planCard").hidden = !plan.length || ses.status !== "active";
  $("plan").replaceChildren(...plan.map((o) => Object.assign(document.createElement("li"), { textContent: o })));
  renderTimer();
  renderRows(s);
  renderAgent(s.agentRun);
  const why = ses.status === "active" ? (await bg({ type: "context:why" }))?.data : null;
  renderTab(why);
}

function mode() { return ses?.status === "active" ? "active" : ses?.status === "break" ? "break" : "over"; }

function renderTimer() {
  if (!ses) return;
  const m = mode(), hero = $("hero"), end = ses.endsAt ? Date.parse(ses.endsAt) : null;
  hero.dataset.mode = m;
  const total = m === "break" ? BREAK_MIN * 60000 : (ses.duration || 25) * 60000;
  const left = end ? Math.max(0, end - Date.now()) : 0;
  const bar = $("ringBar");
  bar.style.strokeDasharray = String(RING);
  bar.style.strokeDashoffset = String(m === "over" ? 0 : RING * (1 - Math.min(1, left / total)));
  if (m === "over") {
    $("time").textContent = "Done";
    $("timeCap").textContent = "";
    $("modeText").textContent = "Session over";
    $("sub").textContent = "Nice work. Start another block whenever you’re ready.";
    $("primary").textContent = "Start another block";
    $("endBtn").hidden = true;
    return;
  }
  $("time").textContent = clock(left);
  $("endBtn").hidden = false;
  if (m === "active") {
    $("timeCap").textContent = "left in this block";
    $("modeText").textContent = "Locked in";
    $("sub").textContent = end ? `${ses.duration || 25} minute block · finishes at ${at(end)}` : "";
    $("primary").textContent = `Take a ${BREAK_MIN} min break`;
  } else {
    $("timeCap").textContent = "of break left";
    $("modeText").textContent = "On a break";
    $("sub").textContent = "Focus and Bodi Vision are paused. Stretch, drink some water, look away from the screen.";
    $("primary").textContent = "Back to focus now";
  }
  document.title = `${clock(left)} · ${m === "break" ? "Break" : sentence(ses.task)}`;
}

function renderTab(why) {
  const icon = $("tabIcon"), text = $("tabText");
  if (!why) { tone(icon, "muted"); text.textContent = ses?.status === "active" ? "Open a website tab and Bodi will say how it reads it." : "Not checking tabs right now."; return; }
  const host = why.page?.host || "this page";
  const v = why.verdict;
  tone(icon, v === "on_task" ? "good" : v === "off_task" ? "bad" : "warn");
  const label = v === "on_task" ? "On task" : v === "off_task" ? "Off task" : "Not sure";
  text.textContent = `${host}: ${label}${why.reasons?.length ? `. ${why.reasons[0]}` : ""}`;
}

function renderRows(s) {
  const verified = !!conns.phoneVerified;
  tone($("phoneIcon"), verified ? "good" : conns.phonePending ? "warn" : "muted");
  $("phoneText").textContent = verified ? `Connected${conns.phoneLast4 ? ` · ••${conns.phoneLast4}` : ""}. Bodi texts you if you drift.`
    : conns.phonePending ? "Waiting for you to finish connecting." : "Not connected. Get check-in texts on your phone.";
  $("phoneBtn").textContent = verified ? "Manage" : conns.phonePending ? "Continue" : "Connect";
  $("phoneBtn").className = verified ? "btn sm" : "btn sm pri";

  const vs = s.visionState || "inactive", on = !!s.visionActive;
  const label = { inactive: "Off", monitoring: "Watching", possible_distraction: "Distracted", distraction_detected: "Check-in sent", cooldown: "Watching", paused: "Paused", error: "Needs attention", loading: "Starting" }[vs] || vs;
  tone($("visionIcon"), vs === "error" ? "bad" : on && vs !== "paused" ? "good" : vs === "paused" ? "warn" : "muted");
  $("visionText").textContent = on || vs === "paused" ? `${label}. Your camera stays on this computer.` : "Off. Optional phone and look-away detection.";
  $("visionPause").hidden = !on || vs === "paused";
  $("visionBtn").textContent = vs === "paused" ? "Resume" : on ? "Open" : "Turn on";
  $("visionBtn").className = on || vs === "paused" ? "btn sm" : "btn sm pri";
}

// ---------- Ask Bodi ----------
const STEP = { list_tabs: "Looked at your tabs", get_current_tab: "Checked the current tab", read_page: "Read the page", get_focus_status: "Checked your session" };
const ENGINE = { elevenlabs: "ElevenLabs", groq: "Groq", nebius: "an open model on Nebius" };
const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function renderAgent(run) {
  const box = $("result");
  box.hidden = !run;
  if (!run) return;
  const running = run.status === "running", failed = run.status === "error";
  box.dataset.state = failed ? "error" : running ? "running" : "done";
  $("spin").hidden = !running;
  $("resultGoal").textContent = running ? `Working on “${run.goal}”` : `You asked: ${run.goal}`;
  $("resultReply").textContent = running ? "One moment…" : run.reply || "Done.";
  // Show steps only when they say something the reply doesn't (the reply often repeats the single step).
  const reply = norm(run.reply);
  const steps = (run.steps || []).map((st) => ({ text: STEP[st.name] || st.summary || st.name.replace(/_/g, " "), ok: st.ok }))
    .filter((st) => !running ? !(reply && (reply.includes(norm(st.text)) || norm(st.text).includes(reply))) : true);
  $("resultSteps").replaceChildren(...steps.map((st) => Object.assign(document.createElement("li"), { textContent: st.text, className: st.ok === false ? "bad" : "" })));
  const meta = [];
  if (!running && !failed) {
    if (ENGINE[run.engine]) meta.push(`Planned by ${ENGINE[run.engine]}`);
    else if (run.fallbackDetail) meta.push(`Basic mode: ${run.fallbackDetail}`);
  }
  $("resultMeta").textContent = meta.join(" · ");
  $("resultMeta").hidden = !meta.length;
  $("resultSteps").hidden = !steps.length;
}

async function ask(text) {
  text = String(text || "").trim();
  if (!text) return;
  $("askBtn").disabled = true;
  const pending = bg({ type: "agent:run", text });
  $("ask").value = "";
  render();
  await pending;
  $("askBtn").disabled = false;
  render();
}
$("askForm").addEventListener("submit", (e) => { e.preventDefault(); ask($("ask").value); });
for (const c of document.querySelectorAll(".chip")) c.addEventListener("click", () => ask(c.textContent));

// ---------- session controls ----------
$("primary").addEventListener("click", async () => {
  const m = mode();
  if (m === "over") { await bg({ type: "unpair" }); return render(); }
  if (m === "active") await bg({ type: "session-event", eventType: "break_started", data: { duration: BREAK_MIN } });
  else {
    const back = (await chrome.storage.local.get("breakResume")).breakResume;
    if (back?.task) {
      await bg({ type: "session-event", eventType: "session_started", data: { task: back.task, duration: back.minutesLeft } });
      if ((await chrome.storage.local.get("visionActive")).visionActive === false || back.visionWasOn) chrome.runtime.sendMessage({ type: "vision:control", action: "resume" }).catch(() => {});
    } else await bg({ type: "session-event", eventType: "break_ended", data: {} });
  }
  render();
});
$("endBtn").addEventListener("click", async () => {
  if (!confirm("End this session?")) return;
  await bg({ type: "session-event", eventType: "session_stopped" });
  render();
});
$("unpair").addEventListener("click", async () => { await bg({ type: "unpair" }); render(); });

// ---------- status rows ----------
$("phoneBtn").addEventListener("click", async () => {
  const b = $("phoneBtn"), note = $("phoneErr");
  b.disabled = true; note.hidden = true;
  try {
    const r = await bg({ type: "connect-phone" });
    if (!r?.ok) {
      note.textContent = r?.error === "messaging_unavailable"
        ? "Phone messaging isn’t enabled on this deployment yet."
        : r?.message || "Couldn’t open phone setup. Try again.";
      note.hidden = false;
    }
  } finally { b.disabled = false; }
});
$("visionBtn").addEventListener("click", async () => {
  const resume = $("visionBtn").textContent === "Resume";
  await bg({ type: "open-vision" });
  if (resume) chrome.runtime.sendMessage({ type: "vision:control", action: "resume" }).catch(() => {});
  setTimeout(render, 400);
});
$("visionPause").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "vision:control", action: "pause" }).catch(() => {});
  setTimeout(render, 300);
});

// ---------- start / pair (no session yet) ----------
for (const b of document.querySelectorAll("#dur button")) b.addEventListener("click", () => {
  minutes = Number(b.dataset.m);
  for (const o of document.querySelectorAll("#dur button")) o.setAttribute("aria-checked", String(o === b));
});
$("startForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("startErr").hidden = true; $("startBtn").disabled = true; $("startBtn").textContent = "Starting…";
  const r = await bg({ type: "start-session", task: $("task").value, duration: minutes, workspace: $("workspace").checked });
  $("startBtn").disabled = false; $("startBtn").textContent = "Lock in";
  if (!r?.ok) {
    $("startErr").textContent = missingRoute(r?.request) || (r?.error === "network" ? "Couldn’t reach Bodi. Check your connection." : r?.message || `Couldn’t start (${r?.error || "unknown"}).`);
    $("startErr").hidden = false; return;
  }
  render();
});
$("pairForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("pairErr").hidden = true; $("pairBtn").disabled = true; $("pairBtn").textContent = "Pairing…";
  const r = await bg({ type: "pair", code: $("code").value.trim() });
  $("pairBtn").disabled = false; $("pairBtn").textContent = "Pair this browser";
  if (!r?.ok) {
    $("pairErr").textContent = missingRoute(r?.request) || (r?.error === "pairing_code_invalid_or_expired" ? "That code is invalid or expired. Codes last 5 minutes; get a fresh one on the site."
      : r?.error === "invalid_pairing_code" ? "That doesn’t look like a pairing code (26 letters and numbers)."
      : r?.error === "network" ? "Couldn’t reach Bodi. Check your connection." : `Pairing failed (${r?.error || "unknown"}).`);
    $("pairErr").hidden = false; return;
  }
  render();
});

// ---------- live updates ----------
chrome.storage.onChanged.addListener(() => render());
setInterval(renderTimer, 250);
render();
bg({ type: "refresh" }).then(render);
setInterval(() => bg({ type: "refresh" }), 20000);
