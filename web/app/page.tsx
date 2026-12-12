"use client";
import { useEffect, useState } from "react";
import LiveApp from "./live";
import Demo from "./demo";
import NebiusDemo from "./nebius-demo";
import { api, Status } from "./lib-client";

const ROT = ["lock in", "start the essay", "put the phone down", "take real breaks", "finish the block"];

function Mood({ m, size, className = "" }: { m: string; size: number; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/bodi/mood/mood-${m}-256.webp`} width={size} height={size} alt="" className={className} />;
}

const FEATURES = [
  { mood: "unimpressed", tag: "New", title: "He spots your phone", body: "Turn on the camera and Bodi watches for a phone in your hands, right on your laptop. Nothing is uploaded, and there's a visible light whenever it's on.", chip: "Your camera may have spotted a phone. Still on task?" },
  { mood: "focus", tag: "New", title: "Text him to start", body: "Text \"Start my history essay for 25 minutes\" from your phone. Bodi plans the block, opens your doc with an outline, and starts the timer once you confirm on your laptop.", chip: "I've queued your workspace. Confirm on your laptop." },
  { mood: "encourage", tag: "Chrome", title: "He catches you when you drift", body: "Wander onto YouTube and he notices straight away. First a nudge, then a redirect or a lock, whichever you pick.", chip: "Back to your history essay?" },
  { mood: "amused", tag: "Phone", title: "He calls your breaks", body: "When the block ends you get one friendly text: water, stretch, walk. No guilt trips and no spam, just one reminder per break.", chip: "Focus block complete. Take five minutes." },
];

const STEPS: [string, string, string][] = [
  ["encourage", "Start a Lock-in", "Type your task here or text it to Bodi. The timer starts straight away, no account."],
  ["focus", "Pair Chrome (optional)", "Load the extension and paste the one-time code. Turn on the camera if you want phone spotting."],
  ["proud", "Finish it", "He nudges you back when you drift, texts your break, and logs every win in your feed."],
];

export default function Home() {
  const [status, setStatus] = useState<Status | null>(null);
  const [rot, setRot] = useState(0);
  useEffect(() => { api<Status>("/api/status").then(setStatus).catch(() => setStatus(null)); }, []);
  useEffect(() => { const t = setInterval(() => setRot((r) => (r + 1) % ROT.length), 2200); return () => clearInterval(t); }, []);

  const rows: [string, boolean, string][] = [
    ["Guest focus timer, dashboard, activity feed", true, status?.database === "supabase" ? "Live, stored in Supabase" : "Live (temporary in-memory storage)"],
    ["Chrome extension pairing, drift and phone-in-view events", true, "Live once you install the extension ZIP"],
    ["Workspace setup from web control", true, status?.aiPlanner === "nebius" ? "Live, open model on Nebius Token Factory" : "Rule-based planner (Nebius not configured)"],
    ["Reminder texts to your phone", !!status?.liveMessaging, status?.liveMessaging ? "Live via Linq (verified numbers only)" : "Simulated: shown in your feed, not texted"],
    ["Text a command to Bodi", !!status?.inboundSms, status?.inboundSms ? "Live via Linq" : "Simulated chat in the demo"],
  ];

  return (
    <main>
      <header className="fixed inset-x-0 top-0 z-50 bg-[#12161F]/70 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center gap-8 px-5 py-3.5">
          <a href="#top" className="inline-flex items-center gap-2 font-serif text-2xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/bodi/brand/brand-app-icon-256.webp" width={30} height={30} alt="" className="rounded-lg" />Bodi
          </a>
          <nav className="hidden gap-6 text-sm text-ink2 sm:flex">
            <a href="#features" className="hover:text-white">Features</a>
            <a href="#open-model" className="hover:text-white">Open model</a>
            <a href="#demo" className="hover:text-white">Demo</a>
            <a href="#live-vs-sim" className="hover:text-white">What&apos;s live</a>
            <a href="/privacy" className="hover:text-white">Privacy</a>
          </nav>
          <a href="#start" className="btn-primary ml-auto px-4 py-2 text-sm">Start free</a>
        </div>
      </header>

      <section id="top" className="relative isolate overflow-hidden px-5 pb-16 pt-32 text-center sm:pt-40">
        <div aria-hidden className="absolute inset-0 -z-10 bg-cover bg-center"
          style={{ backgroundImage: "linear-gradient(180deg,rgba(18,22,31,.55) 0%,rgba(18,22,31,0) 30%,rgba(18,22,31,.2) 70%,#12161F 100%),url(/hero-night.webp)" }} />
        <p className="mx-auto mb-6 inline-flex items-center gap-2 rounded-lg bg-[#161B27]/60 px-3 py-1.5 text-sm ring-1 ring-white/15 backdrop-blur">
          <Mood m="watch" size={18} />Live for Merry Shipmas · no sign-up
        </p>
        <h1 className="mx-auto max-w-4xl text-5xl leading-[1.04] sm:text-7xl">
          <span className="inline-flex items-center gap-3">Bodi <Mood m="focus" size={72} className="inline rounded-2xl bg-white/5 p-1 ring-1 ring-white/10 sm:h-24 sm:w-24" /> helps you</span>
          <br /><span className="text-accent" aria-live="polite">{ROT[rot]}</span>
        </h1>
        <p className="mx-auto mt-6 max-w-xl text-lg text-ink2">Less scrolling. More doing. Bodi is an AI accountability buddy across your browser <em>and</em> your phone: he spots drift, notices when you pick up your phone, calls your breaks, and sets up your work from a text.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <a href="#start" className="btn-primary px-6 py-3.5 text-base">Start a focus session</a>
          <a href="#demo" className="btn-ghost px-6 py-3.5 text-base">Try interactive demo</a>
        </div>
        <p className="mt-4 text-sm text-mut">✓ Free, no account. The timer works on any device; browser monitoring and camera need desktop Chrome.</p>
      </section>

      <LiveApp status={status} />

      <section id="features" className="mx-auto max-w-6xl px-5 py-16">
        <div className="mb-10 grid items-center gap-8 md:grid-cols-2">
          <div>
            <p className="eyebrow mb-2">What&apos;s new in Bodi</p>
            <h2 className="text-4xl sm:text-5xl">Your browser <em>and</em> your phone, covered.</h2>
            <p className="mt-4 text-ink2">Most blockers stop at the browser tab. Bodi also notices the phone in your hand and talks to you by text, so the hardest part, starting, takes one sentence.</p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/bodi/scene/scene-hero-880.webp" width={880} height={292} alt="Bodi the penguin on a cloud at night, working on a laptop" className="w-full rounded-2xl ring-1 ring-white/10" loading="lazy" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {FEATURES.map((f) => (
            <article key={f.title} className="card flex flex-col gap-4">
              <div className="flex items-center gap-3 rounded-xl bg-black/25 p-3">
                <Mood m={f.mood} size={44} />
                <span className="rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm text-[#0E2A2B]">{f.chip}</span>
              </div>
              <div>
                <span className="font-mono text-xs text-accent">{f.tag}</span>
                <h3 className="mt-1 text-2xl">{f.title}</h3>
                <p className="mt-1 text-ink2">{f.body}</p>
              </div>
            </article>
          ))}
        </div>
        <figure className="card mt-6 p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/bodi-vision.png" alt="Bodi Vision in the Chrome extension: on-device camera check with a visible indicator" className="w-full rounded-xl" loading="lazy" />
          <figcaption className="px-2 pt-2 text-sm text-mut">Bodi Vision runs on-device in the extension. Frames never leave your laptop.</figcaption>
        </figure>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-12">
        <div className="mb-8 text-center">
          <h2 className="text-4xl">Set up once. Then he stays quiet.</h2>
          <p className="mt-2 text-ink2">He only speaks up when you drift, when a break is due, or when the block is done.</p>
        </div>
        <ol className="grid gap-4 sm:grid-cols-3">
          {STEPS.map(([m, t, b], i) => (
            <li key={t} className="card text-center">
              <span className="font-mono text-sm text-accent">{i + 1}</span>
              <Mood m={m} size={88} className="mx-auto my-2" />
              <h3 className="text-xl">{t}</h3>
              <p className="mt-1 text-sm text-ink2">{b}</p>
            </li>
          ))}
        </ol>
      </section>

      <NebiusDemo />

      <Demo />

      <section id="live-vs-sim" className="mx-auto max-w-6xl px-5 py-12">
        <h2 className="mb-4 text-3xl">What&apos;s live and what&apos;s simulated</h2>
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <tbody>
              {rows.map(([f, on, d]) => (
                <tr key={f} className="border-b border-white/5 last:border-0">
                  <td className="p-4">{f}</td>
                  <td className="p-4">{on ? <span className="label-live">Live</span> : <span className="label-sim">Simulated</span>}</td>
                  <td className="p-4 text-mut">{d}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="privacy" className="mx-auto max-w-6xl px-5 pb-20">
        <h2 className="mb-4 text-3xl">Privacy by design</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="card"><h3 className="text-xl">Camera stays on your device</h3><p className="mt-1 text-sm text-ink2">Phone spotting is opt-in, runs locally in the extension and shows a visible indicator. No video is uploaded. It sees a phone-shaped object, not what you&apos;re doing on it.</p></div>
          <div className="card"><h3 className="text-xl">Domains, not pages</h3><p className="mt-1 text-sm text-ink2">We store only the site name, like youtube.com. Never full URLs, page content or screenshots.</p></div>
          <div className="card"><h3 className="text-xl">Guest by default</h3><p className="mt-1 text-sm text-ink2">No account. Sessions and any phone number expire after 24 hours. Text STOP or press disconnect to opt out any time.</p></div>
        </div>
      </section>

      <footer className="border-t border-white/10 py-8 text-center text-sm text-mut">
        <Mood m="sleepy" size={40} className="mx-auto mb-2" />
        Bodi · built for Merry Shipmas 2026 · a functional prototype · <a href="/privacy" className="underline">Privacy</a>
      </footer>
    </main>
  );
}
