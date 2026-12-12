import type { Metadata } from "next";
import Link from "next/link";
import { Arrow, SiteFooter, SiteHeader } from "../site-chrome";

export const metadata: Metadata = { title: "Privacy · Bodi", description: "How Bodi and the Bodi Chrome extension handle your data." };

function S({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="space-y-2"><h2 className="text-2xl">{title}</h2><div className="space-y-2 text-ink2">{children}</div></section>;
}

export default function Privacy() {
  return (
    <>
      <SiteHeader />
      <main className="site-width policy">
        <div className="policy-heading">
          <Link className="inline-action" href="/"><Arrow direction="left" /> Back to Bodi</Link>
          <h1>Privacy policy</h1>
          <p>Last updated 12 December 2026. This covers the website bodi-shipmas.vercel.app and the Bodi Chrome extension.</p>
        </div>
        <div className="policy-body">

          <S title="Pages you visit (during a focus block only)">
            <p>To tell a revision video from a random one, the extension reads a page&apos;s title, search query, video channel, first heading and description, and counts scrolling, clicks and key presses (never which keys or what you type). This is judged inside your browser. Only for pages the local rules can&apos;t decide, and only if &quot;Ask Bodi&apos;s AI&quot; is on, the title, search, channel and site name (not the full URL or page content) are sent to the Bodi backend for a verdict. When a page is off task, your session receives the domain only. Outside a focus block the page reader does nothing.</p>
          </S>
          <S title="Asking Bodi to do things">
            <p>Only when you send Bodi a request (from the extension popup, this website or a text), the request goes to the Bodi backend and its configured AI provider (ElevenLabs, Groq or Nebius Token Factory), which picks browser actions from a fixed list: open apps, pages and searches, new Google Docs, Slides or Sheets, Gmail drafts and calendar events for you to send or save, group, pin, mute or close tabs, block or allow sites, reminders and timers. To act on your tabs it may look at their titles and addresses (without query strings) and the few page fields described above. These are used for that request only and are not stored. Closing tabs always asks you first on your laptop. Bodi can&apos;t type into pages, log in, buy anything or read page content.</p>
          </S>
          <S title="Camera (Bodi Vision)">
            <p>Off by default. It turns on only after you click &quot;Start monitoring&quot; on the Bodi Vision page and allow camera access. Frames are analysed in memory on your computer with MediaPipe models bundled in the extension, then discarded. No video, images, faces or landmarks are uploaded, stored or logged. Bodi measures head angle and eye direction from face landmarks; there is no face recognition, identity recognition or emotion inference. Calibration saves only a few angle ranges in your browser. Pause or Stop turns the camera off.</p>
          </S>
          <S title="What the extension sends (only when paired with a session)">
            <p>Event type, time, and small fields: <code>phone_detected</code> or <code>attention_drift</code> with a confidence (0–1) and a duration in seconds; <code>browser_distraction</code> with a domain name only (never a full URL); if the AI option is on, page title, search and channel for unclear pages as described above; session start, break and stop; and a heartbeat saying whether Vision is on. Sent over HTTPS to https://bodi-shipmas.vercel.app/api.</p>
            <p>The extension&apos;s content security policy only allows network connections to bodi-shipmas.vercel.app. The MediaPipe library&apos;s optional usage-logging call is blocked by that policy.</p>
          </S>
          <S title="Stored in your browser">
            <p>The extension keeps your pairing token, Vision settings and a short list of recent nudges in <code>chrome.storage.local</code>. Unpair removes the token. The website keeps your guest session token in this tab&apos;s session storage only.</p>
          </S>
          <S title="Stored on our server">
            <p>Guest sessions have no account. We store your task name, timer, the events above and any queued workspace commands. Access tokens are stored only as hashes. Sessions expire after 24 hours and are then deleted.</p>
            <p>If you choose to connect a phone for reminder texts, we store the number with your explicit consent and only for that session. To keep the chat natural, Bodi keeps a short copy (up to 200 characters) of your recent texts and its replies in that session, and may send them to its AI provider to write a reply. Text STOP or press Disconnect to remove it immediately.</p>
            <p>When you text Bodi, we send the Merry Shipmas hackathon a one-way keyed hash of your number so it can count real users. Your number itself is never shared.</p>
          </S>
          <S title="AI planning">
            <p>When you preview a focus plan, Bodi sends the text you typed and your current task name, if available, to the configured provider. This can be ElevenLabs, Groq or Nebius Token Factory. Bodi checks the response against a fixed list of allowed actions and websites.</p>
            <p>When you ask Bodi to act in Chrome from the website, the extension or a text, the configured provider can receive your request, focus context and relevant results from the extension’s tools, such as tab titles and URLs. If Bodi switches providers, it shares this context with the replacement provider. The extension executes the validated actions and asks you to confirm before closing tabs.</p>
          </S>
          <S title="Not collected">
            <p>Browsing history, page content, keystrokes, audio or contacts. No ads, no selling of data, no analytics trackers.</p>
          </S>
          <p className="text-sm text-mut">Bodi is a hackathon prototype built for Merry Shipmas 2026.</p>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
