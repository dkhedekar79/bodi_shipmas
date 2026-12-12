// Bodi popup: pairing, session controls, and a remote for Bodi Vision.
// Monitoring itself never runs here: the popup closes on blur, so Vision has its own page.
const $ = (id) => document.getElementById(id);
const bg = (msg) => chrome.runtime.sendMessage(msg);
// The popup is only ever a popup now. Old in-tab URLs (welcome, studio) go to the one Focus Studio.
const IN_TAB = ["welcome", "studio"].some(k => new URLSearchParams(location.search).has(k));
if (IN_TAB) location.replace("../studio/studio.html");
const closePopup = () => window.close();

function missingRouteMessage(request) {
  if (request?.status !== 404) return null;
  const endpoint = new URL(request.url);
  return `Bodi’s server couldn’t find ${request.method} ${endpoint.pathname} (HTTP 404). Check the deployment at ${endpoint.host}.`;
}

const VLABEL = { inactive: "Off", monitoring: "Watching", possible_distraction: "Possible phone", distraction_detected: "Check-in sent", cooldown: "Cooldown", paused: "Paused", error: "Error", loading: "Starting" };

async function render() {
  const r = await bg({ type: "state" });
  const s = r?.data || {};
  const p = s.pairing;
  $("unpaired").hidden = !!p;
  $("paired").hidden = !p;
  $("unpair").hidden = !p;
  if (p) {
    const ses = p.session || {};
    $("sesTask").textContent = ses.task || "Focus session";
    const outline = p.plan?.outline || [];
    $("outline").hidden = !outline.length || ses.status !== "active";
    $("outline").replaceChildren(...outline.map((o) => Object.assign(document.createElement("li"), { textContent: o })));
    const ends = ses.endsAt ? new Date(ses.endsAt) : null;
    const left = ends ? Math.max(0, Math.round((ends - Date.now()) / 60000)) : null;
    $("sessionMeta").textContent = `${ses.status || "unknown"}${left !== null && ses.status === "active" ? ` · ${left} min left` : ""}`;
    $("title").textContent = ses.status === "active" ? "Locked in" : ses.status === "break" ? "On a break" : "Session over";
    $("newSession").hidden = ses.status === "active" || ses.status === "break";
    $("breakBtn").disabled = ses.status !== "active";
    $("stopSession").disabled = !(ses.status === "active" || ses.status === "break");
  }
  const why = p?.session?.status === "active" ? (await bg({ type: "context:why" }))?.data : null;
  $("why").hidden = !why;
  if (why) {
    const v = { on_task: "On task", off_task: "Off task", unsure: "Not sure" }[why.verdict] || why.verdict;
    $("why").textContent = `This tab (${why.page?.host || "page"}): ${v}${why.reasons?.length ? ` · ${why.reasons.join(" · ")}` : ""}${why.source === "ai" ? " · judged by AI" : ""}`;
  }
  renderAgent(s.agentRun);
  const vs = s.visionState || "inactive";
  $("vText").textContent = VLABEL[vs] || vs;
  $("vState").dataset.on = String(!!s.visionActive);
  $("pauseVision").hidden = !s.visionActive;
  $("resumeVision").hidden = vs !== "paused";
}

const LABEL = { list_tabs: "Looked at your tabs", get_current_tab: "Checked the current tab", read_page: "Read the page", get_focus_status: "Checked your session" };
function renderAgent(run) {
  $("agent").hidden = !run;
  if (!run) return;
  $("agentHead").textContent = run.status === "running" ? `Working on: ${run.goal}` : run.goal;
  $("agentSteps").replaceChildren(...(run.steps || []).map((st) => Object.assign(document.createElement("li"), {
    textContent: LABEL[st.name] || st.summary || st.name.replace(/_/g, " "), className: st.ok ? "" : "bad",
  })));
  $("agentReply").textContent = run.status === "running" ? "…" : run.reply || "";
  const engines = { elevenlabs: "Planned by ElevenLabs", groq: "Planned by Groq", nebius: "Planned by an open model on Nebius", rules: "Rule-based agent" };
  $("agentEngine").textContent = run.status === "done" ? engines[run.engine] || "" : "";
}
$("askForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = $("ask").value.trim();
  if (!text) return;
  $("askBtn").disabled = true;
  const pending = bg({ type: "agent:run", text });
  $("ask").value = "";
  render();
  await pending;
  $("askBtn").disabled = false;
  render();
});
$("pairForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("pairErr").hidden = true; $("pairBtn").disabled = true; $("pairBtn").textContent = "Pairing…";
  const r = await bg({ type: "pair", code: $("code").value.trim() });
  $("pairBtn").disabled = false; $("pairBtn").textContent = "Pair this browser";
  if (!r?.ok) {
    $("pairErr").textContent = missingRouteMessage(r?.request) || (r?.error === "pairing_code_invalid_or_expired" ? "That code is invalid or expired. Codes last 5 minutes; get a fresh one on the site."
      : r?.error === "invalid_pairing_code" ? "That doesn't look like a pairing code (26 letters and numbers)."
      : r?.error === "network" ? "Couldn't reach Bodi. Check your connection." : `Pairing failed (${r?.error || "unknown"}).`);
    $("pairErr").hidden = false; return;
  }
  render();
});
let minutes = 25;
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
    $("startErr").textContent = missingRouteMessage(r?.request) || (r?.error === "network" ? "Couldn't reach Bodi. Check your connection." : r?.message || `Couldn't start (${r?.error || "unknown"}).`);
    $("startErr").hidden = false; return;
  }
  render();
});
$("newSession").addEventListener("click", async () => { await bg({ type: "unpair" }); render(); });
$("connectPhone").addEventListener("click", async () => {
  const button = $("connectPhone");
  const note = $("phoneNote");
  button.disabled = true;
  note.hidden = true;
  try {
    const result = await bg({ type: "connect-phone" });
    if (result?.ok) return;
    note.textContent = result?.error === "messaging_unavailable"
      ? "Phone messaging isn’t enabled on this deployment. Ask the site owner to configure Apple Messages or WhatsApp."
      : result?.message || "Couldn’t open phone setup. Try again.";
    note.hidden = false;
  } catch {
    note.textContent = "Couldn’t open phone setup. Try again.";
    note.hidden = false;
  } finally {
    button.disabled = false;
  }
});
$("unpair").addEventListener("click", async () => { await bg({ type: "unpair" }); render(); });
$("breakBtn").addEventListener("click", async () => { await bg({ type: "session-event", eventType: "break_started", data: { duration: 5 } }); render(); });
$("stopSession").addEventListener("click", async () => { await bg({ type: "session-event", eventType: "session_stopped" }); render(); });
$("openVision").addEventListener("click", async () => { await bg({ type: "open-vision" }); closePopup(); });
$("pauseVision").addEventListener("click", async () => { await chrome.runtime.sendMessage({ type: "vision:control", action: "pause" }).catch(() => {}); setTimeout(render, 300); });
$("resumeVision").addEventListener("click", async () => { await bg({ type: "open-vision" }); await chrome.runtime.sendMessage({ type: "vision:control", action: "resume" }).catch(() => {}); setTimeout(render, 300); });

chrome.storage.onChanged.addListener(() => render());
render();
bg({ type: "refresh" }).then(render);

// Focus Studio in a full tab, so it doesn't vanish when the popup loses focus.
if (IN_TAB) { /* redirecting to Focus Studio */ }
else $("openStudio").addEventListener("click", async () => { await bg({ type: "open-studio" }); window.close(); });
