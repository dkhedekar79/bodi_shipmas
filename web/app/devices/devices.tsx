"use client";
import Link from "next/link";
import { useState } from "react";
import { AppShell, Spinner } from "../app-shell";
import { useLive } from "../app-client";
import { api } from "../lib-client";

export default function Devices() {
  const { me, live, reload } = useLive(3000);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  if (!me || !live) return <AppShell me={me} active="devices"><Spinner /></AppShell>;
  const c = live.connections;
  const disconnect = async (what: "chrome" | "phone") => {
    setBusy(what); setError(false);
    try {
      if (what === "chrome") await api("/api/disconnect", { method: "POST", body: {} });
      else await api("/api/phone", { method: "POST", body: { action: "disable" } });
      await reload();
    } catch { setError(true); } finally { setBusy(null); }
  };
  return (
    <AppShell me={me} active="devices">
      <div className="station">
        <p className="eyebrow">Connections</p>
        <h1>Your devices.</h1>
        <p className="lede">The timer works on its own. Connect Chrome for tab controls, Vision for motion checks, or your phone for texts.</p>
        {error && <p role="alert">Couldn’t disconnect. Please try again.</p>}
        <section className="panel">
          <div className="device-row">
            <div><strong>Chrome extension</strong><span>{c.extensionPaired ? (c.extensionConnected ? "Connected and checking in" : "Paired, but Chrome looks closed") : "Not connected"}</span></div>
            {c.extensionPaired ? <button className="btn-quiet btn-danger" disabled={busy === "chrome"} onClick={() => disconnect("chrome")}>{busy === "chrome" ? "Disconnecting…" : "Disconnect"}</button>
              : <Link className="btn-quiet" href="/onboarding?step=chrome">Connect</Link>}
          </div>
          <div className="device-row">
            <div><strong>Bodi Vision</strong><span>{c.visionEnabled ? "On. Runs on your computer; video never leaves it" : c.visionCalibrated ? "Calibrated. Turn it on from the extension" : "Not calibrated"}</span></div>
            {!c.visionCalibrated && <Link className="btn-quiet" href="/onboarding?step=vision">Calibrate</Link>}
          </div>
          <div className="device-row">
            <div><strong>Phone</strong><span>{c.phoneVerified ? `Connected${c.phoneLast4 ? ` · ending ${c.phoneLast4}` : ""}${c.phoneChannel === "whatsapp" ? " · WhatsApp" : ""}` : c.phonePending ? "Waiting for your first message" : "Not connected"}</span></div>
            {c.phoneVerified || c.phonePending ? <button className="btn-quiet btn-danger" disabled={busy === "phone"} onClick={() => disconnect("phone")}>{busy === "phone" ? "Disconnecting…" : "Disconnect"}</button>
              : <Link className="btn-quiet" href="/onboarding?step=phone">Connect</Link>}
          </div>
        </section>

        <Link className="link" href="/onboarding">Review the setup checklist <span className="arrow-icon arrow-up" aria-hidden="true" /></Link>
      </div>
    </AppShell>
  );
}
