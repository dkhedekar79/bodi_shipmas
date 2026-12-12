import type { Metadata } from "next";
import Link from "next/link";
import { Arrow, SiteFooter, SiteHeader } from "../site-chrome";

export const metadata: Metadata = {
  title: "Set up Bodi",
  description: "Start a focus timer, pair the desktop Chrome extension, and optionally enable Linq text messages.",
};

export default function SetupPage() {
  return (
    <>
      <SiteHeader />
      <main className="site-width policy setup-guide">
        <div className="policy-heading">
          <Link className="inline-action" href="/"><Arrow direction="left" /> Back to the film</Link>
          <h1>Set up Bodi.</h1>
          <p>Start with the timer. Add Chrome for distraction nudges and connect your phone if you want texts.</p>
        </div>
        <div className="policy-body">
          <section className="space-y-3" id="timer">
            <h2>Start a focus block</h2>
            <p>Open the focus studio, enter your task, choose a time, and press <strong>Start focusing</strong>. The browser timer works on its own. At the end, Bodi starts a five-minute break.</p>
            <Link className="inline-action" href="/focus#start">Open the focus studio <Arrow /></Link>
          </section>
          <section className="space-y-3" id="chrome">
            <h2>Add the desktop Chrome extension</h2>
            <ol>
              <li><a href="/downloads/bodi-extension.zip" download>Download the extension ZIP</a> and unzip it into a folder you’ll keep.</li>
              <li>In desktop Chrome, type <code>chrome://extensions</code> into the address bar. Turn on <strong>Developer mode</strong>.</li>
              <li>Click <strong>Load unpacked</strong> and select the folder that contains <code>manifest.json</code>. Pin Bodi from Chrome’s extensions menu if you want it in the toolbar.</li>
              <li>Start a session in the focus studio. Copy the code under <strong>Connect Chrome</strong>. Open the Bodi popup, choose <strong>Pair with a code</strong>, and paste it. Codes are single-use and expire after five minutes.</li>
            </ol>
            <p>Once it’s paired, choose gentle nudges or blocking in the extension’s settings. For optional phone spotting, open <strong>Bodi Vision</strong>, choose <strong>Start monitoring</strong>, and allow your camera. Keep the Vision tab open. Analysis runs on your device, and <strong>Pause</strong> or <strong>Stop</strong> turns off the camera.</p>
          </section>
          <section className="space-y-3" id="phone">
            <h2>Connect your phone</h2>
            <ol>
              <li>Start a focus session, then choose <strong>Connect phone</strong> in the Chrome extension or scan the <strong>Message Bodi</strong> QR code on the dashboard. The QR link expires after ten minutes.</li>
              <li>Open Apple Messages or WhatsApp, depending on what’s available, and send the prefilled or copied <strong>CONNECT</strong> message.</li>
              <li>Text Bodi a task like “Help me plan 25 minutes for my history essay.” Pair Chrome and reply <strong>READY</strong> to open the suggested workspace.</li>
            </ol>
            <p>If you see <strong>Use phone number instead</strong>, you can link with a six-digit verification code. Reply <strong>STOP</strong> or disconnect from the dashboard at any time. If live texting is off, try the <Link href="/focus#demo">simulated chat</Link>.</p>
          </section>
          <section className="space-y-3" id="linq">
            <h2>Enable Linq on your own deployment</h2>
            <p>Use these steps if you host Bodi. People connecting a phone on an existing deployment can use the steps above.</p>
            <ol>
              <li>Set up a Linq messaging account. Save its API key as <code>LINQ_API_KEY</code> and the assigned E.164 sending number as <code>LINQ_PHONE_NUMBER</code> on the server.</li>
              <li>Point Linq’s <code>message.received</code> webhook at your public Bodi URL followed by <code>/api/webhooks/linq?version=2026-02-03</code>. Save the webhook signing secret as <code>LINQ_WEBHOOK_SECRET</code>.</li>
              <li>For a limited rollout, set <code>PREVERIFIED_PHONES</code> to a comma-separated list of test numbers with country codes. The people using those numbers still need to link each session.</li>
              <li>Set <code>LIVE_MESSAGING=true</code>, then redeploy. In <Link href="/api/status">the status endpoint</Link>, check <code>messagingChannels.messages</code> for Apple Messages. Verify delivery by connecting your own test phone.</li>
            </ol>
            <p>For WhatsApp, connect your Linq WhatsApp line, register its <code>message.received</code> webhook at <code>/api/webhooks/whatsapp</code>, and add <code>LINQ_WHATSAPP_API_KEY</code>, <code>LINQ_WHATSAPP_NUMBER</code>, and <code>LINQ_WHATSAPP_WEBHOOK_SECRET</code>.</p>
            <p>Keep keys and signing secrets in your host’s server settings. Run the current Supabase schema so the webhook, QR invites, and Chrome can share sessions and draft plans.</p>
          </section>
          <section className="space-y-3" id="storage">
            <h2>Optional storage and AI</h2>
            <p>For shared session storage, apply <code>web/supabase/schema.sql</code> in Supabase, then add <code>SUPABASE_URL</code> and <code>SUPABASE_SERVICE_ROLE_KEY</code> to the server. Without them, sessions use temporary memory.</p>
            <p>Add <code>GROQ_API_KEY</code> for live workspace plans and agent requests. To configure a backup planner, set <code>NEBIUS_API_KEY</code> and <code>NEBIUS_MODEL_ID</code>. The website can still preview plans using rules.</p>
          </section>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
