"use client";
import { useEffect, useState } from "react";

export default function PhoneSetup({ numbers }: { numbers: { messages: string | null; whatsapp: string | null } }) {
  const [code, setCode] = useState<string | null>(null);
  const [copyNote, setCopyNote] = useState("");
  useEffect(() => {
    const fragment = window.location.hash.slice(1);
    setCode(/^[a-z0-9-]{26,34}$/i.test(fragment) && fragment.replaceAll("-", "").length === 26 ? fragment : "");
  }, []);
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
            {numbers.messages && (
              <>
                <label htmlFor="connect-message" className="block text-sm text-ink2">Copy this message and paste it into Apple Messages.</label>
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
        ) : <p className="text-sm text-ink2">{code === null ? "Loading your link…" : "Open your Bodi dashboard and scan a new QR code to connect."}</p>}
      </div>
    </main>
  );
}
