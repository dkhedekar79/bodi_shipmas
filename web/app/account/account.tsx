"use client";
import Link from "next/link";
import { useState } from "react";
import { AppShell, PageSkeleton } from "../app-shell";
import { useLive } from "../app-client";
import { api, ApiError } from "../lib-client";
import PersonalityPanel from "./personality";

export default function Account() {
  const { me, live, reload } = useLive(5000);
  const [nameEdit, setName] = useState<string | null>(null);
  const [saved, setSaved] = useState<"idle" | "saving" | "saved">("idle");
  const [busy, setBusy] = useState<string | null>(null);
  const [delErr, setDelErr] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  if (!me || !live) return <AppShell me={me} active="account"><PageSkeleton kind="account" label="Loading settings" /></AppShell>;
  const c = live.connections;
  const name = nameEdit ?? me.name;

  const saveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaved("saving");
    try { await api("/api/me", { method: "PATCH", body: { name } }); await reload(); setSaved("saved"); setTimeout(() => setSaved("idle"), 2000); }
    catch { setSaved("idle"); }
  };
  const disconnect = async (what: "chrome" | "phone") => {
    setBusy(what);
    try {
      if (what === "chrome") await api("/api/disconnect", { method: "POST", body: {} });
      else await api("/api/phone", { method: "POST", body: { action: "disable" } });
      await reload();
    } finally { setBusy(null); }
  };
  const del = async () => {
    setBusy("delete"); setDelErr(null);
    try {
      await api("/api/me", { method: "DELETE", body: { confirm: "delete" } });
      location.replace("/");
    } catch (err) {
      setDelErr(err instanceof ApiError && err.status === 429 ? "Too many tries. Wait a little and try again." : "Couldn’t delete right now. Try again.");
      setBusy(null);
    }
  };
  const since = new Date(me.memberSince).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  return (
    <AppShell me={me} active="account">
      <div className="account">
        <div><h1>Settings & devices</h1><p className="start-hint">Your Bodi is saved in this browser · using Bodi since {since}</p></div>

        <section className="panel">
          <div className="panel-head"><h2>Profile</h2></div>
          <form onSubmit={saveName}>
            <div className="field"><label htmlFor="acc-name">What Bodi calls you</label>
              <input id="acc-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="given-name" placeholder="Optional" /></div>
            <div><button className="btn-main" disabled={saved === "saving" || name.trim() === me.name}>{saved === "saved" ? "Saved ✓" : saved === "saving" ? "Saving…" : "Save"}</button></div>
          </form>
        </section>

        <PersonalityPanel saved={me.personality ?? ""} onSaved={reload} />

        <section className="panel">
          <div className="panel-head"><h2>Devices</h2><Link href="/onboarding">Run setup again</Link></div>
          <div className="device-row">
            <div><strong>Chrome extension</strong><span>{c.extensionPaired ? (c.extensionConnected ? "Connected and checking in" : "Paired, but Chrome looks closed") : "Not connected"}</span></div>
            {c.extensionPaired ? <button className="btn-quiet btn-danger" disabled={busy === "chrome"} onClick={() => disconnect("chrome")}>{busy === "chrome" ? "Disconnecting…" : "Disconnect"}</button>
              : <Link className="btn-quiet" href="/onboarding">Connect</Link>}
          </div>
          <div className="device-row">
            <div><strong>Bodi Vision</strong><span>{c.visionEnabled ? "On. Runs on your computer; video never leaves it" : c.visionCalibrated ? "Calibrated. Turn it on from the extension" : "Not calibrated"}</span></div>
            {!c.visionCalibrated && <Link className="btn-quiet" href="/onboarding">Calibrate</Link>}
          </div>
          <div className="device-row">
            <div><strong>Phone</strong><span>{c.phoneVerified ? `Connected${c.phoneLast4 ? ` · ending ${c.phoneLast4}` : ""}${c.phoneChannel === "whatsapp" ? " · WhatsApp" : ""}` : c.phonePending ? "Waiting for your first message" : "Not connected"}</span></div>
            {c.phoneVerified || c.phonePending ? <button className="btn-quiet btn-danger" disabled={busy === "phone"} onClick={() => disconnect("phone")}>{busy === "phone" ? "Disconnecting…" : "Disconnect"}</button>
              : <Link className="btn-quiet" href="/onboarding">Connect</Link>}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head"><h2>Your data</h2></div>
          <p className="start-hint">There’s no account or password. Your sessions are linked to this browser by a private cookie, so clearing this site’s cookies starts you fresh. You agreed to the <Link className="link" href="/terms">Terms of Service</Link> and <Link className="link" href="/privacy">Privacy Policy</Link> when you started.</p>
        </section>

        <section className="panel danger-zone">
          <div className="panel-head"><h2>Delete my data</h2></div>
          <p className="start-hint">This permanently deletes your session history and settings, and disconnects Chrome and your phone. It can’t be undone.</p>
          {!confirmDel ? (
            <div style={{ marginTop: 14 }}><button className="btn-quiet btn-danger" onClick={() => setConfirmDel(true)}>Delete my data</button></div>
          ) : (
            <div style={{ marginTop: 14, display: "grid", gap: 10 }}>
              <p className="start-hint" style={{ color: "var(--bad)", fontWeight: 600 }}>Are you sure? Everything goes, straight away.</p>
              {delErr && <p className="form-error" role="alert">{delErr}</p>}
              <div style={{ display: "flex", gap: 10 }}>
                <button className="btn-main" style={{ background: "var(--bad)" }} disabled={busy === "delete"} onClick={() => void del()}>{busy === "delete" ? "Deleting…" : "Yes, delete everything"}</button>
                <button type="button" className="btn-quiet" onClick={() => { setConfirmDel(false); setDelErr(null); }}>Cancel</button>
              </div>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
