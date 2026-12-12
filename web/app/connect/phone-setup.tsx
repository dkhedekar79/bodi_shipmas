"use client";
import { QRCodeCanvas } from "qrcode.react";
import { useEffect, useState } from "react";

export default function PhoneSetup({ numbers }: { numbers: { messages: string | null; whatsapp: string | null } }) {
  const [invite, setInvite] = useState<{ code: string; scanUrl: string | null } | null>(null);
  const [copyNote, setCopyNote] = useState("");
  useEffect(() => {
    const url = new URL(window.location.href);
    const fragment = url.hash.slice(1);
    const code = /^[a-z0-9-]{26,34}$/i.test(fragment) && fragment.replaceAll("-", "").length === 26 ? fragment : "";
    const scan = url.searchParams.get("scan") === "1";
    url.search = "";
    setInvite({ code, scanUrl: scan && code ? url.href : null });
  }, []);
  const code = invite?.code;
  const message = `CONNECT ${code ?? ""}`;
  const available = code && (numbers.messages || numbers.whatsapp);
  return (
    <main className="mx-auto max-w-lg px-5 py-12 sm:py-20">
      <div className="card space-y-5">
        <div className="space-y-2">
          <p className="font-serif text-accent">Bodi</p>
          <h1 className="text-3xl">Connect your phone</h1>
          {available && <p className="text-sm text-ink2">Send this connect message to link your Bodi session. You’ll get replies and focus reminders here. Send STOP any time to disconnect.</p>}
        </div>
        {available ? (
          <div className="space-y-3">
            {invite?.scanUrl && (
              <div className="space-y-2 text-center">
                <p className="text-sm text-ink2">Scan with your phone’s camera to open this setup page on your phone.</p>
                <div className="mx-auto w-fit rounded-xl bg-white p-1">
                  <QRCodeCanvas value={invite.scanUrl} size={184} level="M" marginSize={4} title="Open Bodi phone setup" />
                </div>
              </div>
            )}
            {numbers.messages && (
              <>
                <label htmlFor="connect-message" className="block text-sm text-ink2">Copy this message and send it to {numbers.messages} in Apple Messages.</label>
                <input id="connect-message" className="input font-mono text-sm" value={message} readOnly onFocus={event => event.currentTarget.select()} />
                <button className="btn-ghost w-full" onClick={async () => {
                  try { await navigator.clipboard.writeText(message); setCopyNote("Copied. Paste it in Messages and send."); }
                  catch { setCopyNote("Select the connect message above to copy it."); }
                }}>Copy connect message</button>
                {copyNote && <p role="status" className="text-sm text-mint">{copyNote}</p>}
                <a className="btn-primary w-full" href={`sms:${numbers.messages}`}>Open Apple Messages</a>
              </>
            )}
            {numbers.whatsapp && (
              <a className={`${numbers.messages ? "btn-ghost" : "btn-primary"} w-full`}
                href={`https://wa.me/${numbers.whatsapp.slice(1)}?text=${encodeURIComponent(message)}`} rel="noreferrer">
                Open WhatsApp
              </a>
            )}
          </div>
        ) : <p className="text-sm text-ink2">{invite === null ? "Loading your link…" : code ? "Phone messaging isn’t enabled on this deployment." : "Open a Bodi session to get a new phone setup link."}</p>}
      </div>
    </main>
  );
}
