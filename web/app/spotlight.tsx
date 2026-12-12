"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { Arrow } from "./site-chrome";
import OpenStudio from "./open-studio";
import "./reel.css";

const chapters = [
  "Meet Bodi",
  "01 · Text it",
  "02 · The agent",
  "03 · Motion tracking",
  "04 · Smart blocking",
  "05 · It texts you back",
  "Set up in five minutes",
];

const clamp = (value: number) => Math.max(0, Math.min(1, value));

function ease(start: number, end: number, value: number) {
  const x = clamp((value - start) / (end - start));
  return x * x * (3 - 2 * x);
}

function useScrollFilm() {
  const film = useRef<HTMLElement>(null);

  useEffect(() => {
    const root = film.current;
    if (!root) return;
    const stage = root.querySelector<HTMLElement>(".reel-stage")!;
    const shotElements = Array.from(stage.querySelectorAll<HTMLElement>(".reel-shot"));
    const backgrounds = Array.from(stage.querySelectorAll<HTMLElement>(".reel-background"));
    const label = stage.querySelector<HTMLElement>(".reel-current")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const end = shotElements.length - 1;
    let frame = 0;
    let position = 0;
    let active = -1;

    function render(time: number) {
      const current = Math.min(end, Math.max(0, Math.round(time)));
      if (active !== current) {
        active = current;
        stage.dataset.chapter = String(active);
        stage.toggleAttribute("data-ended", active === end);
        label.textContent = chapters[active];
      }
      stage.style.setProperty("--progress", String(time / end));
      for (let index = 0; index <= end; index++) {
        const enter = index === 0 ? 1 : ease(index - .55, index - .03, time);
        const leave = index === end ? 0 : ease(index + .24, index + .58, time);
        const visible = enter > .001 && leave < .999;
        const shot = shotElements[index];
        shot.toggleAttribute("data-visible", visible);
        if (visible) {
          shot.style.setProperty("--enter", enter.toFixed(4));
          shot.style.setProperty("--exit", leave.toFixed(4));
          shot.style.setProperty("--phase", clamp((time - index + .5) / 1).toFixed(4));
        }

        const wipe = index === 0 ? 1 : ease(index - .58, index - .18, time);
        backgrounds[index].style.setProperty("--wipe", wipe.toFixed(4));
      }
    }

    function getTarget() {
      const bounds = root!.getBoundingClientRect();
      const distance = Math.max(1, bounds.height - stage.offsetHeight);
      return clamp(-bounds.top / distance) * end;
    }

    // Glide toward the scroll position at the same speed on any refresh rate (60, 120 Hz...).
    let last = 0;
    function update(now: number) {
      frame = 0;
      const dt = last ? Math.min(64, now - last) : 16;
      last = now;
      const target = getTarget();
      const follow = 1 - Math.exp(-dt / 90);
      position = Math.abs(target - position) < .0005 ? target : position + (target - position) * follow;
      render(position);
      if (position !== target) frame = requestAnimationFrame(update);
      else last = 0;
    }

    function schedule() {
      if (!reduced.matches && !frame) frame = requestAnimationFrame(update);
    }

    function setMode() {
      root!.toggleAttribute("data-reduced", reduced.matches);
      cancelAnimationFrame(frame);
      frame = 0;
      if (!reduced.matches) {
        position = getTarget();
        render(position);
      }
    }

    setMode();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    reduced.addEventListener("change", setMode);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      reduced.removeEventListener("change", setMode);
    };
  }, []);

  return film;
}

function TypeCue({ children }: { children: React.ReactNode }) {
  return <span className="reel-line"><span>{children}</span></span>;
}

export default function Spotlight() {
  const film = useScrollFilm();
  function goToChapter(index: number) {
    const reel = film.current;
    const stage = reel?.querySelector<HTMLElement>(".reel-stage");
    if (!reel || !stage) return;
    const start = reel.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: start + (reel.offsetHeight - stage.offsetHeight) * index / (chapters.length - 1), behavior: "smooth" });
  }
  const mark = <Image src="/bodi/brand/brand-mark-small-256.webp" width={42} height={42} alt="" />;

  return (
    <main className="reel reel-v2" ref={film} id="top" aria-label="Bodi product film">
      <div className="reel-stage" data-chapter="0">
        <div className="reel-backgrounds" aria-hidden="true">
          {chapters.map((chapter, index) => <div className={`reel-background bg-${index}`} key={chapter} />)}
        </div>

        <div className="reel-hud">
          <a href="#top" className="reel-wordmark" aria-label="Bodi, beginning of the film">bodi<span>.</span></a>
          <div>
            <Link className="reel-setup-link" href="/setup">Skip to setup</Link>
            <OpenStudio className="reel-open">Focus Studio <Arrow /></OpenStudio>
          </div>
        </div>

        <article className="reel-shot reel-intro" data-visible>
          <div className="reel-art intro-character" aria-hidden="true">
            <div className="character-shadow" />
            <Image src="/bodi/scene/reel-bodi.webp" width={1026} height={1000} alt="" preload unoptimized />
          </div>
          <div className="reel-copy intro-copy">
            <h1><TypeCue>Make room</TypeCue><TypeCue><em>for focus.</em></TypeCue></h1>
            <p><strong>Bodi is a focus buddy you text.</strong> It sets up your laptop for the task, notices when you drift, and texts you back to work.</p>
            <ul className="v2-tags">
              <li>Text to set up</li><li>Agent in Chrome</li><li>On-device motion tracking</li><li>Smart blocking</li>
            </ul>
          </div>
        </article>

        <article className="reel-shot reel-phone v2-left-art">
          <div className="reel-art phone-art" aria-hidden="true">
            <div className="phone-device">
              <div className="phone-camera" />
              <div className="phone-contact">{mark} Bodi</div>
              <div className="phone-message sent v2-r1">set up my laptop for bio revision, 45 min</div>
              <div className="v2-typing v2-r2"><i /><i /><i /></div>
              <div className="phone-message received v2-r3">On it. Opening your notes and Quizlet, starting a 45 min timer and blocking YouTube till 4:15.</div>
            </div>
          </div>
          <div className="reel-copy">
            <p className="reel-overline">01 · TEXT IT</p>
            <h2><TypeCue>Text Bodi,</TypeCue><TypeCue><em>like a friend.</em></TypeCue></h2>
            <p>No app to open. Text Bodi what you need to get done, from anywhere, in your own words.</p>
          </div>
        </article>

        <article className="reel-shot reel-agent">
          <div className="reel-art agent-art" aria-hidden="true">
            <div className="agent-window">
              <div className="agent-tabs">
                <span className="v2-r1">Bio notes</span><span className="v2-r2">Quizlet · Cell respiration</span><span className="v2-r3">Bodi 45:00</span>
              </div>
              <div className="agent-page">
                <div className="agent-outline v2-r2"><b>Plan</b><i /><i /><i /></div>
                <div className="agent-timer v2-r3">45:00</div>
              </div>
            </div>
            <ul className="agent-log">
              <li className="v2-r1"><b>✓</b> Opened “Bio notes” doc</li>
              <li className="v2-r2"><b>✓</b> Opened Quizlet: cell respiration</li>
              <li className="v2-r3"><b>✓</b> Started a 45 min focus timer</li>
              <li className="v2-r4"><b>✓</b> Blocked youtube.com, tiktok.com</li>
            </ul>
          </div>
          <div className="reel-copy">
            <p className="reel-overline">02 · THE AGENT</p>
            <h2><TypeCue>It sets up</TypeCue><TypeCue><em>your laptop.</em></TypeCue></h2>
            <p>Bodi’s agent works inside Chrome. From one text it opens the right tabs, writes a plan, starts the timer and blocks what would distract you, before you even sit down.</p>
          </div>
        </article>

        <article className="reel-shot reel-motion v2-left-art">
          <div className="reel-art motion-art" aria-hidden="true">
            <div className="motion-cam">
              <span className="motion-live">● On-device</span>
              <div className="motion-head"><i className="eye" /><i className="eye" /><span className="motion-axis" /></div>
              <div className="motion-gaze" />
              <div className="motion-phone v2-r3"><span>Phone · 92%</span></div>
            </div>
            <ul className="motion-chips">
              <li className="ok">Head · on screen</li>
              <li className="ok">Eyes · on task</li>
              <li className="warn v2-r3">Phone · in hand</li>
            </ul>
          </div>
          <div className="reel-copy">
            <p className="reel-overline">03 · MOTION TRACKING</p>
            <h2><TypeCue>It sees when</TypeCue><TypeCue><em>you pick up</em></TypeCue><TypeCue><em>your phone.</em></TypeCue></h2>
            <p>After a 15-second calibration, Bodi Vision tracks your head angle, your gaze and a phone in your hand. It all runs on your laptop, and video never leaves it.</p>
          </div>
        </article>

        <article className="reel-shot reel-block">
          <div className="reel-art block-art" aria-hidden="true">
            <div className="block-card ok"><small>youtube.com</small><strong>The Krebs cycle, explained</strong><span>✓ On task · matches “bio revision”</span></div>
            <div className="block-card bad v2-r2"><small>youtube.com/shorts</small><strong>you won’t believe this…</strong><span>✕ Blocked · off task</span></div>
          </div>
          <div className="reel-copy">
            <p className="reel-overline">04 · SMART BLOCKING</p>
            <h2><TypeCue>Blocks only</TypeCue><TypeCue><em>what’s off-task.</em></TypeCue></h2>
            <p>Bodi judges the page, not just the site. A lecture on YouTube stays open; Shorts don’t. Choose a gentle nudge or a hard block.</p>
          </div>
        </article>

        <article className="reel-shot reel-phone reel-reply v2-left-art">
          <div className="reel-art phone-art" aria-hidden="true">
            <div className="phone-device">
              <div className="phone-camera" />
              <div className="phone-contact">{mark} Bodi</div>
              <div className="phone-message received v2-r1">Phone down? 18 min left on bio revision.</div>
              <div className="phone-message sent v2-r2">ok ok</div>
              <div className="phone-message received v2-r3">Nice. Your notes are back up where you left off.</div>
            </div>
          </div>
          <div className="reel-copy">
            <p className="reel-overline">05 · IT TEXTS YOU BACK</p>
            <h2><TypeCue>And texts you</TypeCue><TypeCue><em>when you slip.</em></TypeCue></h2>
            <p>Drift for too long and Bodi texts you with how much time is left. Reply like you would to a friend, and it fixes your setup.</p>
          </div>
        </article>

        <article className="reel-shot reel-end">
          <div className="reel-art end-orbit" aria-hidden="true"><i /><i /></div>
          <div className="reel-copy">
            <h2><TypeCue>Set up in</TypeCue><TypeCue><em>five minutes.</em></TypeCue></h2>
            <ol className="v2-steps">
              <li><b>1</b>Add to Chrome</li><li><b>2</b>Calibrate Vision</li><li><b>3</b>Connect your phone</li><li><b>4</b>Lock in</li>
            </ol>
            <p className="store-note"><span>Coming soon</span>Bodi will be on the Chrome Web Store shortly, for a one‑click install.</p>
            <div className="reel-end-links">
              <Link className="reel-primary" href="/setup">Start setup <Arrow /></Link>
              <OpenStudio>Open Focus Studio <Arrow /></OpenStudio>
            </div>
            <Link className="reel-privacy" href="/privacy">Privacy</Link>
          </div>
        </article>

        <div className="reel-controls">
          <button type="button" className="reel-scroll" onClick={() => {
            const stage = film.current?.querySelector<HTMLElement>(".reel-stage");
            goToChapter(Math.min(chapters.length - 1, Number(stage?.dataset.chapter ?? 0) + 1));
          }}>Next <Arrow direction="down" /></button>
          <a className="reel-replay" href="#top">Replay film <Arrow direction="left" /></a>
          <span className="reel-current">{chapters[0]}</span>
          <div className="reel-track" aria-hidden="true"><span /></div>
        </div>
      </div>
      <noscript><style>{".reel,.reel-stage{height:auto!important;position:static!important;overflow:visible!important}.reel .reel-shot{position:relative!important;visibility:visible!important;--enter:1!important;--exit:0!important;--phase:1!important;min-height:max(660px,100svh)!important;background:var(--shot-bg)!important}.reel-backgrounds,.reel-controls{display:none!important}"}</style></noscript>
    </main>
  );
}
