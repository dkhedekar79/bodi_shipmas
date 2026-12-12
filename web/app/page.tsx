"use client";
import { useEffect, useState } from "react";
import LiveApp from "./live";
import Demo from "./demo";
import NebiusDemo from "./nebius-demo";
import { api, plannerNames, Status } from "./lib-client";

const STEPS: [string, string][] = [
  ["Say what you're working on", "Type it above or text it to Bodi. The timer starts straight away. No account."],
  ["Add Chrome (optional)", "Install the extension and paste a one-time code. Turn on the camera if you want phone spotting."],
  ["Get it done", "Bodi stays quiet until you drift, a break is due, or the block ends."],
];

const FEATURES = [
  { mood: "encourage", title: "Catches drift in Chrome", body: "Open YouTube mid-essay and Bodi notices. You choose a gentle nudge, a redirect or a hard block." },
  { mood: "unimpressed", title: "Spots your phone", body: "Optional camera check that runs entirely on your laptop. Nothing is uploaded, and a light shows while it's on." },
  { mood: "focus", title: "Start by text", body: "Text “history essay, 25 minutes”. Bodi opens the right tabs with an outline and starts the timer when you confirm." },
  { mood: "amused", title: "Calls your breaks", body: "One short text when the block ends: water, stretch, walk. No streaks, no guilt." },
];

const PRIVACY: [string, string][] = [
  ["Camera stays on your device", "Phone spotting is opt-in and runs locally. No video or images ever leave your laptop."],
  ["Domains, not pages", "We record the site name, like youtube.com. Never full URLs, page content or screenshots."],
  ["Guest by default", "No account. Sessions and phone numbers are deleted after 24 hours. Text STOP to opt out."],
];

function Mood({ m, size }: { m: string; size: number }) {
  return (
    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-white/[.08] bg-surface">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/bodi/mood/mood-${m}-256.webp`} width={size} height={size} alt="" className="block max-w-none" style={{ width: size, height: size }} />
    </span>
  );
}

export default function Home() {
  const [status, setStatus] = useState<Status | null>(null);
  useEffect(() => { api<Status>("/api/status").then(setStatus).catch(() => setStatus(null)); }, []);

  const rows: [string, boolean, string][] = [
    ["Focus timer and activity feed", true, status?.database === "supabase" ? "Stored in Supabase" : "Temporary in-memory storage"],
    ["Chrome extension: drift and phone events", true, "Works once the extension is installed"],
    ["Planning a workspace from text", true, status ? plannerNames[status.webPlanner ?? status.aiPlanner] : "Preview a focus plan below"],
    ["Reminder texts to your phone", !!status?.liveMessaging, status?.liveMessaging ? "Via Linq, verified numbers only" : "Shown in your feed instead of texted"],
    ["Texting a command to Bodi", !!status?.inboundSms, status?.inboundSms ? "Via Linq" : "Try it in the demo below"],
  ];

  return (
    <main>
      <header className="nav">
        <div className="wrap nav-in">
          <a className="logo" href="#top">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/bodi/brand/brand-mark-small-256.webp" width={26} height={26} alt="" />Bodi
          </a>
          <nav className="nav-links" aria-label="Sections">
            <a href="#how">How it works</a><a href="#open-model">Planner</a><a href="#demo">Demo</a><a href="/privacy">Privacy</a>
          </nav>
          <a className="btn-ghost ml-auto h-9 px-3 text-sm" href="/downloads/bodi-extension.zip" download>Get the extension</a>
        </div>
      </header>

      <LiveApp status={status} intro={
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="text-5xl sm:text-6xl">Put the phone down.<br />Get the work done.</h1>
          <p className="lede mx-auto">Bodi is a focus timer that notices when you drift, in your browser or on your phone, and nudges you back.</p>
        </div>
      } />

      <section id="how" className="section">
        <h2 className="text-3xl sm:text-4xl">How it works</h2>
        <ol className="mt-10 grid gap-8 sm:grid-cols-3">
          {STEPS.map(([t, b], i) => (
            <li key={t}>
              <div className="mb-3 flex h-8 w-8 items-center justify-center rounded-full border border-white/15 text-sm font-semibold text-ink2">{i + 1}</div>
              <h3 className="text-lg">{t}</h3>
              <p className="mt-1 text-ink2">{b}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="features" className="section">
        <h2 className="text-3xl sm:text-4xl">Covers your browser and your phone</h2>
        <p className="lede">Most blockers stop at the tab. Bodi also notices the phone in your hand and talks to you by text.</p>
        <div className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2">
          {FEATURES.map((f) => (
            <div key={f.title} className="flex gap-4">
              <Mood m={f.mood} size={44} />
              <div>
                <h3 className="text-lg">{f.title}</h3>
                <p className="mt-1 text-ink2">{f.body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <NebiusDemo />

      <Demo />

      <section id="live-vs-sim" className="section">
        <h2 className="text-3xl">What works today</h2>
        <p className="lede">Bodi is a prototype. Here&apos;s exactly what&apos;s live on this site and what&apos;s simulated.</p>
        <ul className="card mt-8 divide-y divide-white/[.08] p-0">
          {rows.map(([f, on, d]) => (
            <li key={f} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 py-4">
              <span className="min-w-0 flex-1 basis-64 font-medium">{f}</span>
              <span className="w-24">{on ? <span className="label-live">Live</span> : <span className="label-sim">Simulated</span>}</span>
              <span className="basis-56 text-sm text-mut">{d}</span>
            </li>
          ))}
        </ul>
      </section>

      <section id="privacy" className="section">
        <h2 className="text-3xl">Private by default</h2>
        <div className="mt-8 grid gap-8 sm:grid-cols-3">
          {PRIVACY.map(([t, b]) => (
            <div key={t}><h3 className="text-lg">{t}</h3><p className="mt-1 text-ink2">{b}</p></div>
          ))}
        </div>
        <a href="/privacy" className="mt-8 inline-block text-accent hover:underline">Read the full privacy policy →</a>
      </section>

      <footer className="border-t border-white/[.08]">
        <div className="wrap flex flex-wrap items-center justify-between gap-3 py-8 text-sm text-mut">
          <span>Bodi · built for Merry Shipmas 2026</span>
          <a href="/privacy" className="hover:text-foreground">Privacy</a>
        </div>
      </footer>
    </main>
  );
}
