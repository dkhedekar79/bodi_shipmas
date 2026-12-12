import type { Metadata } from "next";
import Link from "next/link";
import { Arrow, SiteFooter, SiteHeader } from "../site-chrome";
import SetupWizard from "./setup-wizard";
import "./setup.css";

export const metadata: Metadata = {
  title: "Set up Bodi",
  description: "Four checked steps: add Bodi to Chrome, calibrate Bodi Vision, connect your phone, and start your first focus session.",
};

export default function SetupPage() {
  return (
    <>
      <SiteHeader />
      <main className="site-width policy setup-guide">
        <div className="policy-heading">
          <Link className="inline-action" href="/"><Arrow direction="left" /> Back to the film</Link>
          <h1>Set up Bodi.</h1>
          <p>Four steps, about five minutes. Each step checks itself: the next one unlocks only once Bodi can see the last one working.</p>
        </div>
        <SetupWizard />
        <details className="selfhost" id="selfhost">
          <summary>Hosting Bodi yourself? Server setup for texting, storage and AI</summary>
          <div className="policy-body">
          <section className="space-y-3" id="linq">
            <h2>Enable Linq on your own deployment</h2>
            <p>Use these steps if you host Bodi. People connecting a phone on an existing deployment can use the steps above.</p>
            <ol>
              <li>Set up a Linq messaging account. Save its API key as <code>LINQ_API_KEY</code> and the assigned E.164 sending number as <code>LINQ_PHONE_NUMBER</code> on the server.</li>
              <li>Point Linq’s <code>message.received</code> webhook at your public Bodi URL followed by <code>/api/webhooks/linq?version=2026-02-03</code>. Save the webhook signing secret as <code>LINQ_WEBHOOK_SECRET</code>.</li>
              <li>Leave <code>PREVERIFIED_PHONES</code> unset for a public deployment. Anyone can connect with a CONNECT code from a Bodi session they opened. Set it only to limit texting to a fixed list of numbers, with country codes.</li>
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
        </details>
      </main>
      <SiteFooter />
    </>
  );
}
