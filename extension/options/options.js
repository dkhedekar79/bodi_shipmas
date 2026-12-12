import { SITE_URL } from "../lib/api.js";

const $ = (id) => document.getElementById(id);
const DOMAIN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

function clean(text) {
  return [...new Set(text.split(/[\s,]+/).map((l) => {
    let d = l.trim().toLowerCase();
    try { if (d.includes("/")) d = new URL(d.includes("://") ? d : "https://" + d).hostname; } catch { return ""; }
    return d.replace(/^www\./, "");
  }).filter((d) => DOMAIN.test(d)))];
}

async function render() {
  const { alwaysAllow, alwaysBlock, siteMode, smartAI } = await chrome.storage.local.get(["alwaysAllow", "alwaysBlock", "siteMode", "smartAI"]);
  $("allowList").value = (alwaysAllow || []).join("\n");
  $("blockList").value = (alwaysBlock || []).join("\n");
  $("smartAI").checked = smartAI !== false;
  for (const r of document.querySelectorAll("input[name=mode]")) r.checked = r.value === (siteMode || "block");
  const s = (await chrome.runtime.sendMessage({ type: "state" }).catch(() => null))?.data || {};
  const p = s.pairing;
  const site = new URL(s.siteUrl || SITE_URL);
  $("site").href = site.href;
  $("site").textContent = site.hostname;
  $("conn").textContent = p ? "Paired" : "Not paired";
  $("ses").textContent = p?.session ? `${p.session.task} · ${p.session.status}` : "–";
  $("unpair").hidden = !p;
}

$("save").addEventListener("click", async () => {
  const alwaysAllow = clean($("allowList").value), alwaysBlock = clean($("blockList").value).filter((d) => !alwaysAllow.includes(d));
  await chrome.storage.local.set({ alwaysAllow, alwaysBlock });
  render();
  $("saved").hidden = false; setTimeout(() => ($("saved").hidden = true), 1500);
});
$("smartAI").addEventListener("change", (e) => chrome.storage.local.set({ smartAI: e.target.checked }));
for (const r of document.querySelectorAll("input[name=mode]")) r.addEventListener("change", () => chrome.storage.local.set({ siteMode: r.value }));
$("vision").addEventListener("click", () => chrome.runtime.sendMessage({ type: "open-vision" }));
$("unpair").addEventListener("click", async () => { await chrome.runtime.sendMessage({ type: "unpair" }); render(); });
render();
