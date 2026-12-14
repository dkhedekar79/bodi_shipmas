"use client";

import Sound from "./sound";
import { Brand } from "./brand";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FilmLinks } from "./auth-links";
import { Blocking, Distractions, Laptop, Phone, Tracking } from "./orbit/demo";
import { timeline } from "./orbit/timeline";
import "./reel.css";

const shots = [
  { name: "Overview", title: <>Meet <em>Bodi.</em></>, text: "Your focus companion. Text Bodi a task and it sets up your workspace, blocks distractions, and nudges you back on track." },
  { name: "Distractions", title: <><span>Distractions are everywhere.</span> <em>Hours of focus lost.</em></>, text: "", art: <Distractions /> },
  { name: "Text to start", title: <><span>Text Bodi anytime</span> <em>Sets your work up, locked in.</em></>, text: "Text Bodi what you want to get done. It opens up your work on your computer and starts a focus session.", art: <Phone /> },
  { name: "Your workspace", title: <><span>Work set up</span> <em>for you.</em></>, text: "", art: <Laptop /> },
  { name: "Bodi Vision", title: <>Eyes on <br/><em>your phone?</em></>, text: "Vision tracks head movement and can text you when it spots phone use. Camera video stays on your device.", art: <Tracking /> },
  { name: "Smart blocking", title: <>Block distractions, <em>keep useful tabs.</em></>, text: "Bodi checks each page against your task. If you’re studying biology, it keeps your YouTube lesson open and blocks Shorts.", art: <Blocking /> },
  { name: "Setup", title: <>Ready to <br/><em>lock in?</em></>, text: "" },
];

export default function Spotlight() {
  const film = useRef<HTMLElement>(null);
  const controller = useRef<ReturnType<typeof timeline> | null>(null);
  const [active, setActive] = useState(0);
  const [playback, setPlayback] = useState<"playing" | "paused" | "idle">("idle");
  const playing = playback === "playing";
  const paused = playback === "paused";
  useEffect(() => {
    const player = timeline(film.current!, setActive, running => {
      setPlayback(running ? "playing" : "idle");
    });
    controller.current = player;
    return () => { controller.current = null; player.destroy(); };
  }, []);
  function go(i: number) {
    controller.current?.jump(i);
  }
  function toggleFilm() {
    controller.current?.play(!playing);
    if (playing) setPlayback("paused");
  }
  const last = shots.length - 1;
  const end = active === last;
  return (
    <main className="orbit" ref={film} aria-label="Bodi product film">
      <div className="orbit-stage" data-shot={active}>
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
          </nav>
          <FilmLinks place="hud" />
        </header>
        {shots.map((shot, i) => (
          <article key={shot.name} className={`chapter shot-${i}`} data-visible={i === 0 ? "" : undefined} aria-label={shot.name}>
            {shot.art && <div className="demo">{shot.art}</div>}
            <div className="script">
              {i === 0 ? <h1>{shot.title}</h1> : <><div className="kicker">{shot.name}</div><h2>{shot.title}</h2></>}
              {shot.text && <p>{shot.text}</p>}
              {i === 0 && (
                <button type="button" className="play" onClick={toggleFilm}>
                  <span>{playing ? <svg viewBox="0 0 20 20"><path d="M5 4h3v12H5zm7 0h3v12h-3z"/></svg> : <svg viewBox="0 0 20 20"><path d="M5 3.8Q5 2 7 3l10 6q1.6 1 0 2L7 17q-2 1-2-.8z"/></svg>}</span>
                  {playing ? "Pause film" : "Play film"}
                </button>
              )}
              {i === last && (
                <>
                  <ol className="flight-plan">
                    <li>Add Bodi to Chrome.</li>
                    <li>Calibrate Vision in a new tab.</li>
                    <li>Scan the QR code to link your phone.</li>
                  </ol>
                  <FilmLinks place="end" />
                  <div className="policies"><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link></div>
                </>
              )}
            </div>
          </article>
        ))}
        <footer className="flight-controls">
          <div className="scene-keys">
            {(["Left", "Right"] as const).map((side, i) => (
              <button key={side} type="button" aria-keyshortcuts={`Arrow${side}`}
                aria-label={i ? "Next scene" : "Previous scene"}
                title={`${i ? "Next" : "Previous"} scene (${side} arrow)`}
                onClick={() => controller.current?.step(i ? 1 : -1)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={i ? "M4 12h16m-7-7 7 7-7 7" : "M20 12H4m7-7-7 7 7 7"}/>
                </svg>
              </button>
            ))}
            {playing || paused || end ? (
              <button type="button" className="next-shot" onClick={() => playing || paused ? toggleFilm() : go(0)}>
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
            <span>0{active + 1}</span>
            {shots.map((s, i) => (
              <button type="button" key={s.name} aria-label={`Scene ${i + 1} · ${s.name}`} aria-current={active === i ? "step" : undefined} onClick={() => go(i)} title={s.name} />
            ))}
            <span>0{shots.length}</span>
          </nav>
          <Sound />
        </footer>
      </div>
      <noscript><style>{".orbit,.orbit-stage{height:auto!important;position:relative!important}.orbit .chapter{display:flex!important;position:relative!important;min-height:90svh;--read:1;--phase:0;--in:1;--out:0}.orbit .script{opacity:1!important}.orbit .flight-controls,.orbit .play,.orbit nav,.orbit .poster,.orbit .demo{display:none}.orbit .glacier{position:fixed}.orbit .orbit-header{position:fixed}"}</style></noscript>
    </main>
  );
}
