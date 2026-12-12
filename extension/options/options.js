const $ = (id) => document.getElementById(id);
const DEFAULTS = ["youtube.com", "tiktok.com", "instagram.com", "x.com", "twitter.com", "reddit.com", "facebook.com", "netflix.com", "twitch.tv"];
const DOMAIN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

function clean(text) {
  return [...new Set(text.split(/[\s,]+/).map((l) => {
    let d = l.trim().toLowerCase();
    try { if (d.includes("/")) d = new URL(d.includes("://") ? d : "https://" + d).hostname; } catch { return ""; }
    return d.replace(/^www\./, "");
  }).filter((d) => DOMAIN.test(d)))];
}

async function render() {
  const { blocklist, siteMode } = await chrome.storage.local.get(["blocklist", "siteMode"]);
  $("list").value = (blocklist || DEFAULTS).join("\n");
  for (const r of document.querySelectorAll("input[name=mode]")) r.checked = r.value === (siteMode || "block");
  const s = (await chrome.runtime.sendMessage({ type: "state" }).catch(() => null))?.data || {};
  const p = s.pairing;
  $("site").href = s.siteUrl || "https://usebodi.vercel.app";
  $("conn").textContent = p ? "Paired" : "Not paired";
  $("ses").textContent = p?.session ? `${p.session.task} · ${p.session.status}` : "–";
  $("unpair").hidden = !p;
}

$("save").addEventListener("click", async () => {
  const list = clean($("list").value);
  await chrome.storage.local.set({ blocklist: list });
  $("list").value = list.join("\n");
  $("saved").hidden = false; setTimeout(() => ($("saved").hidden = true), 1500);
});
$("reset").addEventListener("click", async () => { await chrome.storage.local.set({ blocklist: DEFAULTS }); render(); });
for (const r of document.querySelectorAll("input[name=mode]")) r.addEventListener("change", () => chrome.storage.local.set({ siteMode: r.value }));
$("vision").addEventListener("click", () => chrome.runtime.sendMessage({ type: "open-vision" }));
$("unpair").addEventListener("click", async () => { await chrome.runtime.sendMessage({ type: "unpair" }); render(); });
render();
