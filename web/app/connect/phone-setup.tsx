"use client";
import { QRCodeCanvas } from "qrcode.react";
import { useState, useSyncExternalStore } from "react";

function subscribeToLocation(update: () => void) {
  window.addEventListener("hashchange", update);
  window.addEventListener("popstate", update);
  return () => {
    window.removeEventListener("hashchange", update);
    window.removeEventListener("popstate", update);
  };
}

export default function PhoneSetup({ numbers }: { numbers: { messages: string | null; whatsapp: string | null } }) {
  const href = useSyncExternalStore(subscribeToLocation, () => window.location.href, () => null);
  const [copyNote, setCopyNote] = useState("");
  const url = href ? new URL(href) : null;
  const fragment = url?.hash.slice(1) ?? "";
  const code = /^[a-z0-9-]{26,34}$/i.test(fragment) && fragment.replaceAll("-", "").length === 26 ? fragment : "";
  const selection = url?.searchParams.get("channel");
  const channel = selection === "messages" || selection === "whatsapp" ? selection : null;
  let scanUrl: string | null = null;
  if (url?.searchParams.get("scan") === "1" && code) {
    url.search = "";
    if (channel) url.searchParams.set("channel", channel);
    scanUrl = url.href;
  }
  const message = `CONNECT ${code}`;
  const messages = channel !== "whatsapp" ? numbers.messages : null;
  const whatsapp = channel !== "messages" ? numbers.whatsapp : null;
  const channelName = channel === "whatsapp" ? "WhatsApp" : "iMessage";
  const available = code && (messages || whatsapp);
  return (
    <main className="mx-auto max-w-lg px-5 py-12 sm:py-20">
      <div className="card space-y-5">
        <div className="space-y-2">
          <p className="font-serif text-accent">Bodi</p>
          <h1 className="text-3xl">{channel ? `Connect with ${channelName}` : "Connect your phone"}</h1>
          {available && <p className="text-sm text-ink2">Send this connect message to link your Bodi session. You’ll get replies and focus reminders here. Send STOP any time to disconnect.</p>}
        </div>
        {available ? (
          <div className="space-y-3">
            {scanUrl && (
              <div className="space-y-2 text-center">
                <p className="text-sm text-ink2">{channel ? `Scan with your phone’s camera to finish connecting with ${channelName}.` : "Scan with your phone’s camera to open this setup page."}</p>
                <div className="mx-auto w-fit rounded-xl bg-white p-1">
                  <QRCodeCanvas value={scanUrl} size={184} level="M" marginSize={4} title="Open Bodi phone setup" />
                </div>
              </div>
            )}
            {messages && (
              <>
                <label htmlFor="connect-message" className="block text-sm text-ink2">Copy this message and send it to {messages} in Apple Messages. If the send arrow is green, carrier charges may apply.</label>
                <input id="connect-message" className="input font-mono text-sm" value={message} readOnly onFocus={event => event.currentTarget.select()} />
                <button className="btn-ghost w-full" onClick={async () => {
                  try { await navigator.clipboard.writeText(message); setCopyNote("Copied. Paste it in Messages and send."); }
                  catch { setCopyNote("Select the connect message above to copy it."); }
                }}>Copy connect message</button>
                {copyNote && <p role="status" className="text-sm text-mint">{copyNote}</p>}
                <a className="btn-primary w-full" href={`sms:${messages}`}>Open Apple Messages</a>
              </>
            )}
            {whatsapp && (
              <a className={`${messages ? "btn-ghost" : "btn-primary"} w-full`}
                href={`https://wa.me/${whatsapp.slice(1)}?text=${encodeURIComponent(message)}`} rel="noreferrer">
                Open WhatsApp
              </a>
            )}
          </div>
        ) : <p className="text-sm text-ink2">{href === null ? "Loading your link…"
          : !code ? "Open a Bodi session to get a new phone setup link."
          : channel ? `${channelName} isn’t available on this deployment. Choose another channel in Bodi.`
          : "Phone messaging isn’t enabled on this deployment."}</p>}
      </div>
    </main>
  );
}
