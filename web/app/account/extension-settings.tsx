"use client";
// Settings that live in the Chrome extension (blocking rules, AI page checks, Bodi Vision), edited here
// through the extension bridge. They stay in that browser; nothing here is sent to the Bodi server.
import Link from "next/link";
import { useEffect, useState } from "react";
import { askExtension, useExtensionInstalled } from "../app-client";
import { setPetHidden, usePetHidden } from "../bodi-pet";
import PetLauncher, { useMacPet } from "../pet-launcher";

interface ExtSettings { alwaysAllow: string[]; alwaysBlock: string[]; smartAI: boolean; petEnabled?: boolean; }

export function BodiPetPanel() {
  const siteHidden = usePetHidden();
  const installed = useExtensionInstalled();
  const [extOff, setExtOff] = useState(false);
  useEffect(() => {
    if (!installed) return;
    void askExtension("get_settings", {}, 5000).then((r) => setExtOff((r.data as ExtSettings | undefined)?.petEnabled === false));
  }, [installed]);
  const hidden = siteHidden || extOff;
  const mac = useMacPet();
  return (
    <section className="panel" id="bodi">
      <div className="panel-head"><h2>Bodi on screen</h2></div>
      <label className="toggle setting-row">
        <span><b>Show Bodi in the corner</b><small>{installed ? "On this site and on every tab in Chrome." : "On this site. Add the Chrome extension to have Bodi on every tab."} Click Bodi to chat; hover to see today’s focus time and your current session.</small></span>
        <input type="checkbox" checked={!hidden} onChange={(e) => { setPetHidden(!e.target.checked); setExtOff(!e.target.checked); }} />
      </label>
      {mac && <div className="setting-row"><span><b>Bodi Pet for Mac</b><small>If you installed the desktop app, Bodi can float over your other apps too.</small></span><PetLauncher className="btn-quiet" /></div>}
    </section>
  );
}

export function ExtensionSettings() {
  const installed = useExtensionInstalled();
  const [s, setS] = useState<ExtSettings | null>(null);
  const [allow, setAllow] = useState("");
  const [block, setBlock] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!installed) return;
    let off = false;
    void askExtension("get_settings", {}, 5000).then((r) => {
      if (off) return;
      if (!r.ok || !r.data) return setLoadError(r.error || "Reload this page to reconnect the extension.");
      const d = r.data as ExtSettings;
      setS(d); setAllow(d.alwaysAllow.join("\n")); setBlock(d.alwaysBlock.join("\n"));
    });
    return () => { off = true; };
  }, [installed]);

  const save = async (patch: Partial<ExtSettings> & { allowText?: string; blockText?: string }) => {
    setState("saving");
    const r = await askExtension("set_settings", { settings: patch }, 5000);
    if (!r.ok || !r.data) return setState("error");
    const d = r.data as ExtSettings;
    setS(d); setAllow(d.alwaysAllow.join("\n")); setBlock(d.alwaysBlock.join("\n"));
    setState("saved"); setTimeout(() => setState("idle"), 1800);
  };

  return (
    <section className="panel" id="blocking">
      <div className="panel-head"><h2>Blocking</h2></div>
      {!installed ? (
        <p className="start-hint">Blocking rules are kept by the Bodi Chrome extension. Open this page in Chrome with the extension installed to change them. <Link className="link" href="/onboarding?step=chrome">Set up Chrome</Link></p>
      ) : loadError ? <p className="form-error" role="alert">{loadError}</p> : !s ? <p className="start-hint">Loading your extension settings…</p> : <>
        <p className="start-hint">During a focus block Bodi reads what each page is about and how you’re using it, then blocks pages that pull you off task. YouTube Shorts is blocked by default; YouTube videos that fit your task stay open.</p>
        <label className="toggle setting-row">
          <span><b>Ask Bodi’s AI about unclear pages</b><small>Sends only the page title, search and channel for pages the local rules can’t decide.</small></span>
          <input type="checkbox" checked={s.smartAI} onChange={(e) => void save({ smartAI: e.target.checked })} />
        </label>
        <div className="lists">
          <div className="field"><label htmlFor="always-allow">Always allow</label>
            <textarea id="always-allow" rows={5} spellCheck={false} value={allow} onChange={(e) => setAllow(e.target.value)} placeholder="khanacademy.org" /></div>
          <div className="field"><label htmlFor="always-block">Always block</label>
            <textarea id="always-block" rows={5} spellCheck={false} value={block} onChange={(e) => setBlock(e.target.value)} placeholder={"tiktok.com\nyoutube.com/shorts"} /></div>
        </div>
        <p className="start-hint">One site per line. Add a path to block part of a site, like youtube.com/shorts.</p>
        <div className="setting-actions">
          <button className="btn-main" disabled={state === "saving"} onClick={() => void save({ allowText: allow, blockText: block })}>{state === "saving" ? "Saving…" : state === "saved" ? "Saved ✓" : "Save lists"}</button>
          <a className="btn-quiet" href="/vision">Open Bodi Vision</a>
          {state === "error" && <span className="form-error" role="alert">Couldn’t save. Reload the page and try again.</span>}
        </div>
      </>}
    </section>
  );
}
