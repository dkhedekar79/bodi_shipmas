const $ = (id) => document.getElementById(id);
const domain = (new URLSearchParams(location.search).get("d") || "").toLowerCase().replace(/[^a-z0-9.-]/g, "");
$("domain").textContent = domain || "This site";

const r = await chrome.runtime.sendMessage({ type: "state" }).catch(() => null);
const ses = r?.data?.pairing?.session;
if (ses?.task) $("task").textContent = ses.task;
if (ses?.endsAt && ses.status === "active") {
  const tick = () => {
    const ms = Date.parse(ses.endsAt) - Date.now();
    $("left").textContent = ms > 0 ? `${Math.ceil(ms / 60000)} min left in this block.` : "This block is ending now.";
  };
  tick(); setInterval(tick, 15000);
}

$("back").addEventListener("click", () => {
  if (history.length > 1) history.back();
  else chrome.tabs.getCurrent((t) => t && chrome.tabs.remove(t.id));
});
$("allow").addEventListener("click", async () => {
  if (!domain) return;
  await chrome.runtime.sendMessage({ type: "allow-site", domain });
  location.href = `https://${domain}/`;
});
