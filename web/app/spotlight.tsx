"use client";

import { Brand } from "./brand";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FilmLinks } from "./auth-links";
import { Blocking, Distractions, Laptop, Phone, Tracking } from "./orbit/demo";
import { Draft, Design, FocusTime, Week, Challenge } from "./orbit/showcase";
import { film, type Chapter } from "./orbit/film";
import { timeline } from "./orbit/timeline";
import Demo from "./onboarding/demo";
import "./reel.css";
import "./orbit/showcase.css";

const content: Record<Chapter, { title: React.ReactNode; text?: string; art?: React.ReactNode }> = {
  intro: { title: <>Meet <em>Bodi.</em></>, text: "Text Bodi a task. It gets your workspace ready, blocks distractions and tracks your focus." },
  noise: { title: <><span>Distractions are everywhere.</span> <em>Hours of focus lost.</em></>, art: <Distractions /> },
  text: { title: <><span>Text Bodi anytime.</span> <em>Tell it the goal.</em></>, text: "One message to Bodi gets things moving in Chrome on your computer.", art: <Phone /> },
  draft: { title: <>Bodi starts <em>writing.</em></>, text: "It finds sources, opens a document and drafts the copy you asked for.", art: <Draft /> },
  design: { title: <>And creates <em>the artwork.</em></>, text: "Bodi opens your image editor in Chrome, writes the prompt and generates the art.", art: <Design /> },
  work: { title: <><span>Work set up</span> <em>for you.</em></>, text: "Your tabs are open. Your 25-minute focus session starts.", art: <Laptop /> },
  vision: { title: <>Eyes on <br/><em>your phone?</em></>, text: "Vision tracks head movement on your device and can text you when it spots phone use.", art: <Tracking /> },
  block: { title: <>Block distractions, <em>keep useful tabs.</em></>, text: "Bodi checks each page against your goal. A Saturn video stays open. Shorts sends you back to work.", art: <Blocking /> },
  time: { title: <>Where did those <em>25 minutes go?</em></>, text: "Bodi tracks time in Chrome so you can see when you focused and when you drifted.", art: <FocusTime /> },
  week: { title: <>7 days <em>in a row.</em></>, text: "Open Progress to see your streak, compare days and revisit past sessions.", art: <Week /> },
  group: { title: <>Focus <em>together.</em></>, text: "Invite friends with a group code. Compare Focus Scores each week. Your tasks and sites stay private.", art: <Challenge /> },
  setup: { title: <>Ready to <br/><em>lock in?</em></> },
};
const shots = film.map(shot => ({ ...shot, ...content[shot.id] }));
const number = (value: number) => String(value).padStart(2, "0");

export default function Spotlight({ startWithDemo = false }: { startWithDemo?: boolean }) {
  const filmRoot = useRef<HTMLElement>(null);
  const controller = useRef<ReturnType<typeof timeline> | null>(null);
  const [active, setActive] = useState(0);
  const [demo, setDemo] = useState(startWithDemo);
  const [playback, setPlayback] = useState<"playing" | "paused" | "idle">("idle");
  const playing = playback === "playing";
  const paused = playback === "paused";
  useEffect(() => {
    const player = timeline(filmRoot.current!, setActive, running => {
      setPlayback(running ? "playing" : "idle");
    });
    controller.current = player;
    return () => { controller.current = null; player.destroy(); };
  }, []);
  function go(i: number) {
    controller.current?.jump(i);
  }
  function watchDemo() {
    if (playing) { controller.current?.play(false); setPlayback("paused"); }
    setDemo(true);
  }
  function toggleFilm() {
    controller.current?.play(!playing);
    if (playing) setPlayback("paused");
  }
  const last = shots.length - 1;
  const end = active === last;
  return (
    <main className="orbit" ref={filmRoot} style={{ height: `${shots.length * 100}svh` }} aria-label="Bodi product film">
      <div className="orbit-stage" data-shot={active} data-playback={playback}>
        <div className="glacier" aria-hidden="true" />
        <div className="aurora" aria-hidden="true" />
        <canvas className="space" aria-hidden="true"/>
        <div className="poster" aria-hidden="true" />
        <canvas className="flyer" aria-hidden="true" />
        <header className="orbit-header">
          <button type="button" onClick={() => go(0)} className="orbit-logo" aria-label="Bodi home">
            <Brand />
          </button>
          <nav aria-label="Film navigation">
            {["Overview", "How it works", "Setup"].map((name, i) => (
              <button type="button" key={name} aria-current={(active === 0 ? 0 : end ? 2 : 1) === i ? "step" : undefined} onClick={() => go([0, 1, last][i])}>{name}</button>
            ))}
            <button type="button" className="nav-demo" onClick={watchDemo} aria-haspopup="dialog">Watch the demo</button>
          </nav>
          <FilmLinks place="hud" />
        </header>
        {shots.map((shot, i) => (
          <article key={shot.name} className={`chapter shot-${shot.id}`} data-visible={i === 0 ? "" : undefined} aria-label={shot.name}>
            {shot.art && <div className="demo">{shot.art}</div>}
            <div className="script">
              {i === 0 ? <h1>{shot.title}</h1> : <><div className="kicker">{shot.name}</div><h2>{shot.title}</h2></>}
              {shot.text && <p>{shot.text}</p>}
              {i === 0 && (
                <div className="hero-actions">
                  <button type="button" className="play" onClick={toggleFilm}>
                    <span>{playing ? <svg viewBox="0 0 20 20"><path d="M5 4h3v12H5zm7 0h3v12h-3z"/></svg> : <svg viewBox="0 0 20 20"><path d="M5 3.8Q5 2 7 3l10 6q1.6 1 0 2L7 17q-2 1-2-.8z"/></svg>}</span>
                    {playing ? "Pause film" : "Play film"}
                  </button>
                  <button type="button" className="demo-cta" onClick={watchDemo} aria-haspopup="dialog">
                    Watch the full demo
                    <small>Every feature · No download needed</small>
                  </button>
                </div>
              )}
              {i === last && (
                <>
                  <ol className="flight-plan">
                    <li>Add Bodi to Chrome.</li>
                    <li>Calibrate Vision in a new tab.</li>
                    <li>Scan the QR code to link your phone.</li>
                  </ol>
                  <FilmLinks place="end" />
                  <p className="demo-instead">
                    Rather not install the extension?{" "}
                    <button type="button" onClick={watchDemo} aria-haspopup="dialog">Watch the demo instead</button>
                    {" "}to see everything Bodi does.
                  </p>
                  <div className="policies"><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link></div>
                </>
              )}
            </div>
          </article>
        ))}
        <footer className="flight-controls">
          <div className="scene-keys">
            {(["Left", "Right"] as const).map((side, i) => (
              <button disabled={i ? end : active === 0} key={side} type="button" aria-keyshortcuts={`Arrow${side}`}
                aria-label={i ? "Next scene" : "Previous scene"}
                title={`${i ? "Next" : "Previous"} scene (${side} arrow)`}
                onClick={() => controller.current?.step(i ? 1 : -1)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={i ? "M4 12h16m-7-7 7 7-7 7" : "M20 12H4m7-7-7 7 7 7"}/>
                </svg>
              </button>
            ))}
            {playing || paused || end ? (
              <button type="button" className="next-shot" aria-label={playing ? "Pause film" : paused ? "Resume film" : "Replay"} onClick={() => { if (end && !playing && !paused) controller.current?.replay(); else toggleFilm(); }}>
                <span>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d={playing ? "M9 6v12M15 6v12" : paused ? "M7 4L19 12 7 20Z" : "M4 10a8 8 0 1 1 1 7M4 4v6h6"}/>
                  </svg>
                </span>
                {playing ? "Pause film" : paused ? "Resume film" : "Replay"}
              </button>
            ) : <span>Use arrow keys to explore</span>}
          </div>
          <nav aria-label="Chapters" className="chapters">
            <span>{number(active + 1)}</span>
            {shots.map((s, i) => (
              <button type="button" key={s.name} aria-label={`Scene ${i + 1} · ${s.name}`} aria-current={active === i ? "step" : undefined} onClick={() => go(i)} title={s.name} />
            ))}
            <span>{number(shots.length)}</span>
          </nav>
          <span className="current-caption" aria-live={playing ? "off" : "polite"}>{shots[active].name}</span>
        </footer>
      </div>
      {demo && <Demo onClose={() => setDemo(false)} closeLabel="Back to the site" />}
      <noscript><style>{".orbit,.orbit-stage{height:auto!important;position:relative!important}.orbit .chapter{display:flex!important;position:relative!important;min-height:90svh;--read:1;--phase:0;--in:1;--out:0}.orbit .script{opacity:1!important}.orbit .flight-controls,.orbit .hero-actions,.orbit .demo-instead,.orbit nav,.orbit .poster,.orbit .demo{display:none}.orbit .glacier{position:fixed}.orbit .orbit-header{position:fixed}"}</style></noscript>
    </main>
  );
}
