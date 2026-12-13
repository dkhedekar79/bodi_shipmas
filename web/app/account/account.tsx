"use client";
import Link from "next/link";
import { useState } from "react";
import { AppShell, Spinner } from "../app-shell";
import { logOut, useLive } from "../app-client";
import { api, ApiError } from "../lib-client";

export default function Account() {
  const { me, live, reload } = useLive(5000);
  const [nameEdit, setName] = useState<string | null>(null);
  const [saved, setSaved] = useState<"idle" | "saving" | "saved">("idle");
  const [busy, setBusy] = useState<string | null>(null);
  const [pw, setPw] = useState("");
  const [delErr, setDelErr] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  if (!me || !live) return <AppShell me={me} active="account"><Spinner label="Loading your account" /></AppShell>;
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
  const del = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("delete"); setDelErr(null);
    try {
      await api("/api/me", { method: "DELETE", body: { password: pw } });
      location.assign("/?deleted=1");
    } catch (err) {
      setDelErr(err instanceof ApiError && err.status === 401 ? "That password isn’t right." : "Couldn’t delete right now. Try again.");
      setBusy(null);
    }
  };
  const since = new Date(me.memberSince).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  return (
    <AppShell me={me} active="account">
      <div className="account">
        <div><h1>Account & devices</h1><p className="start-hint">Signed in as {me.email} · member since {since}</p></div>

        <section className="panel">
          <div className="panel-head"><h2>Profile</h2></div>
          <form onSubmit={saveName}>
            <div className="field"><label htmlFor="acc-name">Name</label>
              <input id="acc-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required autoComplete="name" /></div>
            <div><button className="btn-main" disabled={saved === "saving" || !name.trim() || name.trim() === me.name}>{saved === "saved" ? "Saved ✓" : saved === "saving" ? "Saving…" : "Save"}</button></div>
          </form>
        </section>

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
          <div className="panel-head"><h2>Legal</h2></div>
          <p className="start-hint">You agreed to the <Link className="link" href="/terms">Terms of Service</Link> and <Link className="link" href="/privacy">Privacy Policy</Link> when you signed up.</p>
          <div style={{ marginTop: 14 }}><button className="btn-quiet" onClick={() => void logOut()}>Log out</button></div>
        </section>

        <section className="panel danger-zone">
          <div className="panel-head"><h2>Delete account</h2></div>
          <p className="start-hint">This permanently deletes your account, your session history, and any connected devices. It can’t be undone.</p>
          {!confirmDel ? (
            <div style={{ marginTop: 14 }}><button className="btn-quiet btn-danger" onClick={() => setConfirmDel(true)}>Delete my account</button></div>
          ) : (
            <form onSubmit={del} style={{ marginTop: 14 }}>
              <div className="field"><label htmlFor="del-pw">Enter your password to confirm</label>
                <input id="del-pw" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" required autoFocus /></div>
              {delErr && <p className="form-error" role="alert">{delErr}</p>}
              <div style={{ display: "flex", gap: 10 }}>
                <button className="btn-main" style={{ background: "var(--bad)" }} disabled={busy === "delete" || !pw}>{busy === "delete" ? "Deleting…" : "Delete forever"}</button>
                <button type="button" className="btn-quiet" onClick={() => { setConfirmDel(false); setPw(""); setDelErr(null); }}>Cancel</button>
              </div>
            </form>
          )}
        </section>
      </div>
    </AppShell>
  );
}
