"use client";
import Link from "next/link";
import { useState } from "react";
import type { Conns } from "../lib-client";
import { api } from "../lib-client";

export default function Devices({ c, reload }: { c: Conns; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const disconnect = async (what: "chrome" | "phone") => {
    setBusy(what); setError(false);
    try {
      if (what === "chrome") await api("/api/disconnect", { method: "POST", body: {} });
      else await api("/api/phone", { method: "POST", body: { action: "disable" } });
      await reload();
    } catch { setError(true); } finally { setBusy(null); }
  };
  return (
    <section className="panel" id="devices">
      <div className="panel-head">
        <h2>Devices</h2>
        <Link className="link" href="/onboarding">Setup checklist</Link>
      </div>
      {error && <p role="alert">Couldn’t disconnect. Please try again.</p>}
      <div className="device-row">
        <div><strong>Chrome extension</strong><span>{c.extensionPaired ? (c.extensionConnected ? "Connected and checking in" : "Paired, but Chrome looks closed") : "Not connected"}</span></div>
        {c.extensionPaired ? <button className="btn-quiet btn-danger" disabled={busy === "chrome"} onClick={() => disconnect("chrome")}>{busy === "chrome" ? "Disconnecting…" : "Disconnect"}</button>
          : <Link className="btn-quiet" href="/onboarding?step=chrome">Connect</Link>}
      </div>
      <div className="device-row">
        <div><strong>Bodi Vision</strong><span>{c.visionEnabled ? "On. Focus detection runs on your computer." : c.visionCalibrated ? "Calibrated. Open Vision when you lock in" : "Not calibrated"}</span></div>
        <a className="btn-quiet" href={c.visionCalibrated ? "/vision" : "/vision?setup=1"}>{c.visionCalibrated ? "Open" : "Calibrate"}</a>
      </div>
      <div className="device-row">
        <div><strong>Phone</strong><span>{c.phoneVerified ? `Connected${c.phoneLast4 ? ` · ending ${c.phoneLast4}` : ""}${c.phoneChannel === "whatsapp" ? " · WhatsApp" : ""}` : c.phonePending ? "Waiting for your first message" : "Not connected"}</span></div>
        {c.phoneVerified || c.phonePending ? <button className="btn-quiet btn-danger" disabled={busy === "phone"} onClick={() => disconnect("phone")}>{busy === "phone" ? "Disconnecting…" : "Disconnect"}</button>
          : <Link className="btn-quiet" href="/onboarding?step=phone">Connect</Link>}
      </div>
    </section>
  );
}
