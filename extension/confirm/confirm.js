// Confirmation window for agent actions that are hard to undo (closing tabs). No answer in time means no.
const q = new URLSearchParams(location.search);
const id = q.get("id");
document.getElementById("q").textContent = q.get("text") || "Do this?";
const answer = async (ok) => { try { await chrome.runtime.sendMessage({ type: "agent:confirm", id, ok }); } finally { window.close(); } };
document.getElementById("yes").addEventListener("click", () => answer(true));
document.getElementById("no").addEventListener("click", () => answer(false));
let left = Number(q.get("secs")) || 60;
const tick = () => { document.getElementById("t").textContent = `Skipping in ${left}s if you don't answer.`; if (left-- <= 0) answer(false); };
tick(); setInterval(tick, 1000);
document.getElementById("yes").focus();
