// Runs in Chrome's isolated content-script world in the top-level document.
(() => {
  const selector = "a[href], button, input[type=button], input[type=submit], [role=button], [role=tab], details > summary:first-of-type";
  let snapshot;

  const label = (value) => value?.replace(/\s+/g, " ").trim().slice(0, 100) || "";
  function describe(element) {
    if (!element.isConnected || element.matches(":disabled") || element.closest("[inert], [aria-hidden=true], [aria-disabled=true]") ||
        !element.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) return null;
    const name = label(element.getAttribute("aria-label")) || label(element.innerText) ||
      (element instanceof HTMLInputElement ? label(element.value) : "") || label(element.title);
    if (!name) return null;
    if (element instanceof HTMLAnchorElement) {
      let url;
      try { url = new URL(element.href); } catch { return null; }
      if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password || element.hasAttribute("download")) return null;
      return { name, kind: "link", destination: url.href };
    }
    if (element.matches("details > summary:first-of-type")) return { name, kind: "disclosure" };
    return { name, kind: "button" };
  }

  function inspect({ query, linkHost }) {
    const targets = new Map();
    const terms = query?.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    const controls = [];
    let remaining = 3600;
    for (const element of document.querySelectorAll(selector)) {
      const control = describe(element);
      if (!control) continue;
      const destination = control.destination ? new URL(control.destination) : null;
      const host = destination?.hostname || "";
      if (linkHost && host !== linkHost && !host.endsWith("." + linkHost)) continue;

      // Query strings can contain private information. Match against and share only the public-facing address.
      const address = destination ? destination.origin + destination.pathname : "";
      const searchable = (control.name + " " + address).toLowerCase();
      if (!terms.every(term => searchable.includes(term))) continue;

      const ref = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
      const item = { ref, name: control.name, kind: control.kind, ...(address && { address: address.slice(0, 140) }) };
      remaining -= JSON.stringify(item).length + 1;
      if (remaining < 0) break;
      controls.push(item);
      targets.set(ref, { element, control });
      if (controls.length === 22) break;
    }
    snapshot = { href: location.href, targets };
    const headings = [...new Set(Array.from(document.querySelectorAll("h1, h2, h3"))
      .filter(element => element.checkVisibility({ checkVisibilityCSS: true }))
      .map(element => label(element.innerText)).filter(Boolean))].slice(0, 8);
    return { ok: true, controls, headings };
  }

  function activate({ ref }) {
    const target = snapshot?.targets.get(ref);
    const current = target && describe(target.element);
    if (!current || snapshot.href !== location.href || JSON.stringify(current) !== JSON.stringify(target.control)) {
      return { ok: false, error: "That control changed. Inspect the page again." };
    }
    snapshot.targets.delete(ref);
    if (current.kind === "link") location.assign(current.destination);
    else if (current.kind === "disclosure") target.element.parentElement.open = !target.element.parentElement.open;
    else target.element.click();
    return { ok: true, summary: `${current.kind === "link" ? "Followed" : "Activated"} “${current.name}”.` };
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message?.type === "bodi:inspect") respond(inspect(message));
    if (message?.type === "bodi:activate") respond(activate(message));
  });
})();
