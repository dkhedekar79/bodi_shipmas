const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const domain = (q.get("d") || "").toLowerCase().replace(/[^a-z0-9.-]/g, "");
const back = q.get("u") || "";
const path = q.get("k") || "";
let reasons = [];
try { reasons = JSON.parse(q.get("r") || "[]").filter((x) => typeof x === "string").slice(0, 4); } catch { /* none */ }
$("domain").textContent = domain || "this site";
for (const r of reasons) $("why").append(Object.assign(document.createElement("li"), { textContent: r }));

async function send(message) {
  try {
    if (chrome.runtime?.id) return await chrome.runtime.sendMessage(message);
  } catch { /* The extension may have reloaded while this tab was open. */ }
  $("error").textContent = "Reload this page to reconnect to Bodi.";
}
const st = await send({ type: "state" });
const ses = st?.data?.pairing?.session;
if (ses?.task) $("task").textContent = ses.task;
if (ses?.endsAt && ses.status === "active") {
  const tick = () => {
    const ms = Date.parse(ses.endsAt) - Date.now();
    $("left").textContent = ms > 0 ? `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2,"0")} remaining` : "This block is ending now.";
  };
  tick(); setInterval(tick, 1000);
}

const safeBack = /^https?:\/\//.test(back) ? back : domain ? `https://${domain}/` : null;
$("back").addEventListener("click", async (event) => {
  if (!event.isTrusted) return;
  const result = await send({ type: "context:back" });
  if (result && !result.data) location.replace("https://bodi-shipmas.vercel.app/lockin");
});
$("allow").addEventListener("click", async () => {
  const result = await send({ type: "context:allow", host: domain, path, scope: "page" });
  if (result?.ok && safeBack) location.href = safeBack;
});
$("allowSite").addEventListener("click", async () => {
  const result = await send({ type: "context:allow", host: domain, scope: "site" });
  if (result?.ok && safeBack) location.href = safeBack;
});
