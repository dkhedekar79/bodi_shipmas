"use client";

import { Arrow } from "./site-chrome";
import { useEffect, useState } from "react";
import LiveApp from "./live";
import { api, plannerNames, type Status } from "./lib-client";

export default function FocusWorkspace() {
  const [status, setStatus] = useState<Status | null>(null);
  useEffect(() => {
    api<Status>("/api/status").then(setStatus).catch(() => {});
  }, []);
  const whatsapp = status?.messagingChannels?.whatsapp;
  const planner = status ? plannerNames[status.webPlanner ?? status.aiPlanner] : "Try a plan in the playground";

  return (
    <section className="studio" aria-labelledby="studio-title">
      <LiveApp status={status} intro={
        <div className="studio-intro">
          <p className="section-label"><i /> Focus studio</p>
          <h2 id="studio-title">What will you<br className="desktop-break" /> work on?</h2>
          <p>Give yourself a quiet block of time. Start here, or pair the Chrome extension from your session to add distraction nudges.</p>
          <a className="inline-action" href="/downloads/bodi-extension.zip" download>Download the Chrome extension <Arrow /></a>
        </div>
      } />
      <details id="live-vs-sim" className="site-width availability">
        <summary>What’s available in this deployment</summary>
        <dl>
          <div><dt>Session storage</dt><dd>{status ? (status.database === "supabase" ? "Persistent storage" : "Temporary storage") : "Checking availability"}</dd></div>
          <div><dt>Workspace planner</dt><dd>{planner}</dd></div>
          <div><dt>Reminder texts</dt><dd>{status ? ((status.liveMessaging || whatsapp) ? "Live for verified numbers" : "Simulated in your activity feed") : "Checking availability"}</dd></div>
          <div><dt>Text commands</dt><dd>{status ? ((status.inboundSms || whatsapp) ? "Live" : "Simulated in the playground") : "Checking availability"}</dd></div>
        </dl>
      </details>
    </section>
  );
}
