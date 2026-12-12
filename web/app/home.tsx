import Image from "next/image";
import Link from "next/link";
import OpenStudio from "./open-studio";
import Reveal from "./reveal";
import { Arrow, SiteFooter, SiteHeader } from "./site-chrome";
import "./home.css";

const mark = <Image src="/bodi/brand/brand-mark-small-256.webp" width={28} height={28} alt="" />;

function Phone({ children }: { children: React.ReactNode }) {
  return (
    <div className="mock-phone">
      <div className="mock-phone-head">{mark}<span>Bodi</span></div>
      <div className="mock-phone-thread">{children}</div>
    </div>
  );
}

const features = [
  {
    id: "text",
    label: "01 · Text it",
    title: "Text Bodi, like a friend.",
    body: "No app to open. Text Bodi what you need to get done, from anywhere, in your own words.",
    art: (
      <Phone>
        <p className="bubble out">set up my laptop for bio revision, 45 min</p>
        <p className="bubble in">On it. Opening your notes and Quizlet, starting a 45 min timer and blocking YouTube till 4:15.</p>
      </Phone>
    ),
  },
  {
    id: "agent",
    label: "02 · The agent",
    title: "It sets up your laptop.",
    body: "Bodi’s agent works inside Chrome. From one text it opens the right tabs, writes a plan, starts the timer and blocks what would distract you, before you even sit down.",
    art: (
      <div className="mock-stack">
        <div className="mock-window">
          <div className="mock-tabs"><span>Bio notes</span><span>Quizlet · Cell respiration</span></div>
          <div className="mock-window-body">
            <div className="mock-lines"><b>Plan</b><i /><i /><i /></div>
            <div className="mock-timer">45:00</div>
          </div>
        </div>
        <ul className="mock-log">
          <li><b>✓</b>Opened “Bio notes” doc</li>
          <li><b>✓</b>Opened Quizlet: cell respiration</li>
          <li><b>✓</b>Started a 45 min focus timer</li>
          <li><b>✓</b>Blocked youtube.com, tiktok.com</li>
        </ul>
      </div>
    ),
  },
  {
    id: "vision",
    label: "03 · Motion tracking",
    title: "It sees when you drift.",
    body: "After a 15-second calibration, Bodi Vision tracks your head angle, your gaze and a phone in your hand. It all runs on your laptop, and video never leaves it.",
    art: (
      <div className="mock-stack">
        <div className="mock-cam">
          <span className="mock-cam-live">● On-device</span>
          <div className="mock-cam-head"><i /><i /></div>
          <div className="mock-cam-phone"><span>Phone · 92%</span></div>
        </div>
        <ul className="mock-chips">
          <li className="ok">Head · on screen</li>
          <li className="ok">Eyes · on task</li>
          <li className="warn">Phone · in hand</li>
        </ul>
      </div>
    ),
  },
  {
    id: "blocking",
    label: "04 · Smart blocking",
    title: "Blocks only what’s off-task.",
    body: "Bodi judges the page, not just the site. A lecture on YouTube stays open; Shorts don’t. Choose a gentle nudge or a hard block.",
    art: (
      <div className="mock-stack">
        <div className="mock-page ok"><small>youtube.com</small><strong>The Krebs cycle, explained</strong><span>✓ On task · matches “bio revision”</span></div>
        <div className="mock-page bad"><small>youtube.com/shorts</small><strong>you won’t believe this…</strong><span>✕ Blocked · off task</span></div>
      </div>
    ),
  },
  {
    id: "reply",
    label: "05 · It texts you back",
    title: "And texts you when you slip.",
    body: "Drift for too long and Bodi texts you with how much time is left. Reply like you would to a friend, and it fixes your setup.",
    art: (
      <Phone>
        <p className="bubble in">Phone down? 18 min left on bio revision.</p>
        <p className="bubble out">ok ok</p>
        <p className="bubble in">Nice. Your notes are back up where you left off.</p>
      </Phone>
    ),
  },
];

const steps = ["Add to Chrome", "Calibrate Vision", "Connect your phone", "Lock in"];

export default function Home() {
  return (
    <>
      <SiteHeader />
      <Reveal />
      <main className="home">
        <section className="home-hero site-width">
          <div className="hero-copy">
            <p className="eyebrow" data-reveal>Your focus buddy</p>
            <h1 data-reveal style={{ "--i": 1 } as React.CSSProperties}>Make room <span>for focus.</span></h1>
            <p className="hero-lede" data-reveal style={{ "--i": 2 } as React.CSSProperties}>
              <strong>Bodi is a focus buddy you text.</strong> It sets up your laptop for the task, notices when you drift, and texts you back to work.
            </p>
            <div className="hero-actions" data-reveal style={{ "--i": 3 } as React.CSSProperties}>
              <Link className="site-button" href="/setup">Start setup <Arrow direction="right" /></Link>
              <OpenStudio className="site-button button-quiet">Open Focus Studio <Arrow /></OpenStudio>
            </div>
            <p className="hero-meta" data-reveal style={{ "--i": 4 } as React.CSSProperties}>Free · About five minutes to set up · Video stays on your laptop</p>
          </div>
          <div className="hero-art" data-reveal style={{ "--i": 2 } as React.CSSProperties}>
            <Image src="/bodi/scene/reel-bodi.webp" width={1026} height={1000} alt="Bodi, a penguin wearing headphones" preload sizes="(max-width: 860px) 80vw, 520px" />
          </div>
        </section>

        <section className="home-features" id="how" aria-labelledby="how-title">
          <div className="site-width">
            <header className="section-head" data-reveal>
              <p className="eyebrow">How it works</p>
              <h2 id="how-title">One text, and your laptop is ready.</h2>
            </header>
            <div className="feature-list">
              {features.map((f) => (
                <article className="feature" key={f.id} id={f.id}>
                  <div className="feature-copy" data-reveal>
                    <p className="eyebrow">{f.label}</p>
                    <h3>{f.title}</h3>
                    <p>{f.body}</p>
                  </div>
                  <div className="feature-art" data-reveal style={{ "--i": 1 } as React.CSSProperties} aria-hidden="true">{f.art}</div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="home-setup site-width" aria-labelledby="setup-title">
          <div className="setup-panel" data-reveal>
            <p className="eyebrow">Get started</p>
            <h2 id="setup-title">Set up in five minutes.</h2>
            <ol className="setup-steps">
              {steps.map((s, i) => <li key={s}><b>{i + 1}</b>{s}</li>)}
            </ol>
            <div className="hero-actions">
              <Link className="site-button" href="/setup">Start setup <Arrow direction="right" /></Link>
              <OpenStudio className="site-button button-quiet">Open Focus Studio <Arrow /></OpenStudio>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
