// Bodi popup: pairing, session controls, and a remote for Bodi Vision.
// Monitoring itself never runs here: the popup closes on blur, so Vision has its own page.
const $ = (id) => document.getElementById(id);
const bg = (msg) => chrome.runtime.sendMessage(msg);
if (new URLSearchParams(location.search).has("welcome")) document.body.classList.add("page");

const VLABEL = { inactive: "Off", monitoring: "Watching", possible_distraction: "Possible phone", distraction_detected: "Check-in sent", cooldown: "Cooldown", paused: "Paused", error: "Error", loading: "Starting" };

async function render() {
  const r = await bg({ type: "state" });
  const s = r?.data || {};
  const p = s.pairing;
  $("siteLink").href = s.siteUrl || "https://usebodi.vercel.app";
  $("unpaired").hidden = !!p;
  $("paired").hidden = !p;
  $("unpair").hidden = !p;
  if (p) {
    const ses = p.session || {};
    $("task").textContent = ses.task || "Focus session";
    const ends = ses.endsAt ? new Date(ses.endsAt) : null;
    const left = ends ? Math.max(0, Math.round((ends - Date.now()) / 60000)) : null;
    $("sessionMeta").textContent = `${ses.status || "unknown"}${left !== null && ses.status === "active" ? ` · ${left} min left` : ""}`;
    $("title").textContent = ses.status === "active" ? "Locked in" : ses.status === "break" ? "On a break" : "Bodi is paired";
    $("breakBtn").disabled = ses.status !== "active";
    $("stopSession").disabled = !(ses.status === "active" || ses.status === "break");
  }
  const vs = s.visionState || "inactive";
  $("vText").textContent = VLABEL[vs] || vs;
  $("vState").dataset.on = String(!!s.visionActive);
  $("pauseVision").hidden = !s.visionActive;
  $("resumeVision").hidden = vs !== "paused";
}

$("pairForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("pairErr").hidden = true; $("pairBtn").disabled = true; $("pairBtn").textContent = "Pairing…";
  const r = await bg({ type: "pair", code: $("code").value.trim() });
  $("pairBtn").disabled = false; $("pairBtn").textContent = "Pair this browser";
  if (!r?.ok) {
    $("pairErr").textContent = r?.error === "pairing_code_invalid_or_expired" ? "That code is invalid or expired. Codes last 5 minutes; get a fresh one on the site."
      : r?.error === "invalid_pairing_code" ? "That doesn't look like a pairing code (26 letters and numbers)."
      : r?.error === "network" ? "Couldn't reach Bodi. Check your connection." : `Pairing failed (${r?.error || "unknown"}).`;
    $("pairErr").hidden = false; return;
  }
  render();
});
$("unpair").addEventListener("click", async () => { await bg({ type: "unpair" }); render(); });
$("breakBtn").addEventListener("click", async () => { await bg({ type: "session-event", eventType: "break_started", data: { duration: 5 } }); render(); });
$("stopSession").addEventListener("click", async () => { await bg({ type: "session-event", eventType: "session_stopped" }); render(); });
$("openVision").addEventListener("click", async () => { await bg({ type: "open-vision" }); window.close(); });
$("pauseVision").addEventListener("click", async () => { await chrome.runtime.sendMessage({ type: "vision:control", action: "pause" }).catch(() => {}); setTimeout(render, 300); });
$("resumeVision").addEventListener("click", async () => { await bg({ type: "open-vision" }); await chrome.runtime.sendMessage({ type: "vision:control", action: "resume" }).catch(() => {}); setTimeout(render, 300); });

chrome.storage.onChanged.addListener(() => render());
render();
bg({ type: "refresh" }).then(render);
