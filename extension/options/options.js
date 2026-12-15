import { sendToBodi as bg } from "../shared/runtime.js";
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
  const { alwaysAllow, alwaysBlock, smartAI } = await chrome.storage.local.get(["alwaysAllow", "alwaysBlock", "smartAI"]);
  $("allowList").value = (alwaysAllow || []).join("\n");
  $("blockList").value = (alwaysBlock || []).join("\n");
  $("smartAI").checked = smartAI !== false;
  const s = (await bg({ type: "state" }))?.data || {};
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
$("vision").addEventListener("click", () => bg({ type: "open-vision" }));
$("unpair").addEventListener("click", async () => { await bg({ type: "unpair" }); render(); });
render();
