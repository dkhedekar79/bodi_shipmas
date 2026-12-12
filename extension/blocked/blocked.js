const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const domain = (q.get("d") || "").toLowerCase().replace(/[^a-z0-9.-]/g, "");
const back = q.get("u") || "";
const path = q.get("k") || "";
let reasons = [];
try { reasons = JSON.parse(q.get("r") || "[]").filter((x) => typeof x === "string").slice(0, 4); } catch { /* none */ }
$("domain").textContent = domain || "this site";
for (const r of reasons) $("why").append(Object.assign(document.createElement("li"), { textContent: r }));

const st = await chrome.runtime.sendMessage({ type: "state" }).catch(() => null);
const ses = st?.data?.pairing?.session;
if (ses?.task) $("task").textContent = ses.task;
if (ses?.endsAt && ses.status === "active") {
  const tick = () => {
    const ms = Date.parse(ses.endsAt) - Date.now();
    $("left").textContent = ms > 0 ? `${Math.ceil(ms / 60000)} min left in this block.` : "This block is ending now.";
  };
  tick(); setInterval(tick, 15000);
}

const safeBack = /^https?:\/\//.test(back) ? back : domain ? `https://${domain}/` : null;
$("back").addEventListener("click", () => {
  if (history.length > 2) history.go(-2); // skip the page that was blocked
  else chrome.tabs.getCurrent((t) => t && chrome.tabs.remove(t.id));
});
$("allow").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "context:allow", host: domain, path, scope: "page" });
  if (safeBack) location.href = safeBack;
});
$("allowSite").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "context:allow", host: domain, scope: "site" });
  if (safeBack) location.href = safeBack;
});
