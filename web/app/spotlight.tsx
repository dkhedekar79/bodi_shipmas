"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { Arrow } from "./site-chrome";
import "./reel.css";

const chapters = [
  "Meet Bodi",
  "Start a timer",
  "Stay on task",
  "Pair Chrome",
  "Connect your phone",
  "Set up Linq",
  "Start focusing",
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
    const timer = stage.querySelector<HTMLElement>(".clock-digits")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const end = shotElements.length - 1;
    let frame = 0;
    let position = 0;
    let active = -1;
    let lastTimer = "";

    function render(time: number) {
      const current = Math.min(end, Math.max(0, Math.round(time)));
      if (active !== current) {
        active = current;
        stage.dataset.chapter = String(active);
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

      if (time >= .45 && time <= 1.6) {
        const seconds = 1500 - Math.floor(ease(.95, 1.6, time) * 9);
        const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
        if (clock !== lastTimer) timer.textContent = lastTimer = clock;
      }
    }

    function getTarget() {
      const bounds = root!.getBoundingClientRect();
      const distance = Math.max(1, bounds.height - stage.offsetHeight);
      return clamp(-bounds.top / distance) * end;
    }

    function update() {
      frame = 0;
      const target = getTarget();
      position = Math.abs(target - position) < .001 ? target : position + (target - position) * .24;
      render(position);
      if (position !== target) frame = requestAnimationFrame(update);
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

  return (
    <main className="reel" ref={film} id="top" aria-label="Bodi product film">
      <div className="reel-stage" data-chapter="0">
        <div className="reel-backgrounds" aria-hidden="true">
          {chapters.map((chapter, index) => <div className={`reel-background bg-${index}`} key={chapter} />)}
        </div>

        <div className="reel-hud">
          <a href="#top" className="reel-wordmark" aria-label="Bodi, beginning of the film">bodi<span>.</span></a>
          <div>
            <Link className="reel-setup-link" href="/setup">Setup guide</Link>
            <Link className="reel-open" href="/focus#start">Open Bodi <Arrow /></Link>
          </div>
        </div>

        <article className="reel-shot reel-intro" data-visible>
          <div className="intro-orbit reel-art" aria-hidden="true"><i /><i /><i /></div>
          <div className="reel-art intro-character" aria-hidden="true">
            <div className="character-shadow" />
            <Image src="/bodi/scene/reel-bodi.webp" width={1026} height={1000} alt="" preload unoptimized />
          </div>
          <div className="reel-copy intro-copy">
            <h1><TypeCue>Make room</TypeCue><TypeCue><em>for focus.</em></TypeCue></h1>
            <p>Bodi helps you plan a task, notice when you drift, and get back to it.</p>
          </div>
        </article>

        <article className="reel-shot reel-plan">
          <div className="reel-art clock-art" aria-hidden="true">
            <div className="clock-outline" />
            <div className="clock-face">
              <span className="clock-label">HISTORY ESSAY</span>
              <span className="clock-digits">25:00</span>
              <span className="clock-label">FOCUS BLOCK</span>
            </div>
            <div className="clock-prompt">“Give me 25 minutes for my essay.”</div>
          </div>
          <div className="reel-copy">
            <h2><TypeCue>One task.</TypeCue><TypeCue><em>One timer.</em></TypeCue></h2>
            <p>Enter what you’ll work on, choose a time, and start focusing. When the timer ends, take a five-minute break.</p>
          </div>
        </article>

        <article className="reel-shot reel-drift">
          <div className="reel-art drift-art" aria-hidden="true">
            <div className="drift-tab drift-tab-one"><span>Another tab</span><i /><i /><i /></div>
            <div className="drift-tab drift-tab-two"><span>One more video</span><i /><i /><i /></div>
            <aside className="drift-notice">
              <Image src="/bodi/brand/brand-mark-small-256.webp" width={65} height={65} alt="" />
              <div><small>Bodi</small><strong>Back to your essay?</strong></div>
            </aside>
          </div>
          <div className="reel-copy">
            <h2><TypeCue>Drift happens.</TypeCue><TypeCue><em>Come back.</em></TypeCue></h2>
            <p>Let Chrome nudge you when you open a distracting tab. Optional Bodi Vision can spot your phone, with camera analysis on your device.</p>
          </div>
        </article>

        <article className="reel-shot reel-chrome">
          <div className="reel-art chrome-art" aria-hidden="true">
            <div className="chrome-sheet">
              <div className="chrome-address"><i /><i /><i /><span>chrome://extensions</span></div>
              <div className="chrome-switch"><span>Developer mode</span><i /></div>
              <div className="chrome-load">Load unpacked <Arrow /></div>
              <div className="chrome-identity"><Image src="/bodi/brand/brand-mark-small-256.webp" width={55} height={55} alt="" /><span>Bodi<small>Focus companion</small></span></div>
            </div>
            <div className="chrome-pair"><span>Connect Chrome</span><strong>Pair with a code</strong><div><i /><i /><i /><i /><i /><i /></div></div>
          </div>
          <div className="reel-copy">
            <h2><TypeCue>Add Bodi</TypeCue><TypeCue><em>to Chrome.</em></TypeCue></h2>
            <ol>
              <li>Download the extension ZIP and unzip it.</li>
              <li>In <code>chrome://extensions</code>, turn on Developer mode. Choose Load unpacked and select the folder.</li>
              <li>Start a session and paste the Connect Chrome code into the extension. Bodi Vision is optional.</li>
            </ol>
          </div>
        </article>

        <article className="reel-shot reel-phone">
          <div className="reel-art phone-art" aria-hidden="true">
            <div className="phone-glow" />
            <div className="phone-device">
              <div className="phone-camera" />
              <div className="phone-contact"><Image src="/bodi/brand/brand-mark-small-256.webp" width={42} height={42} alt="" /> Bodi</div>
              <div className="phone-message sent">Help me plan 25 minutes for my essay.</div>
              <div className="phone-message received">Here’s your draft. Reply READY to queue it.</div>
              <span className="phone-example">EXAMPLE MESSAGES</span>
            </div>
          </div>
          <div className="reel-copy">
            <h2><TypeCue>Bodi,</TypeCue><TypeCue><em>by text.</em></TypeCue></h2>
            <p>In your session, scan the Message Bodi QR code and send the connect message.</p>
            <p>Text Bodi for a plan. Pair Chrome, then reply READY to open your workspace. Send STOP to disconnect.</p>
          </div>
        </article>

        <article className="reel-shot reel-linq">
          <div className="reel-art linq-art" aria-hidden="true">
            <div className="linq-route">
              <div className="linq-node"><span>Linq</span><small>message.received</small></div>
              <div className="linq-wire"><i /></div>
              <div className="linq-node"><span>Bodi</span><small>/api/webhooks/linq</small></div>
            </div>
            <div className="linq-status"><i /> Signed webhook</div>
          </div>
          <div className="reel-copy">
            <p className="reel-overline">For your own Bodi deployment</p>
            <h2><TypeCue>Switch on</TypeCue><TypeCue><em>live texts.</em></TypeCue></h2>
            <ol>
              <li>Save your Linq API key and assigned number on the server.</li>
              <li>Register the <code>message.received</code> webhook and save its signing secret.</li>
              <li>Set <code>LIVE_MESSAGING=true</code>, redeploy, and verify with your own test phone.</li>
            </ol>
          </div>
        </article>

        <article className="reel-shot reel-end">
          <div className="reel-art end-orbit" aria-hidden="true"><i /><i /></div>
          <div className="reel-copy">
            <h2><TypeCue>Ready to <em>focus?</em></TypeCue></h2>
            <div className="reel-end-links">
              <Link className="reel-primary" href="/focus#start">Start a session <Arrow /></Link>
              <Link href="/setup">Setup guide <Arrow /></Link>
              <a href="/downloads/bodi-extension.zip" download>Download extension <Arrow direction="down" /></a>
            </div>
            <Link className="reel-privacy" href="/privacy">Privacy</Link>
          </div>
        </article>

        <div className="reel-controls">
          <span className="reel-scroll">Scroll to play <Arrow direction="down" /></span>
          <a className="reel-replay" href="#top">Replay film <Arrow direction="left" /></a>
          <span className="reel-current">{chapters[0]}</span>
          <div className="reel-track" aria-hidden="true"><span /></div>
        </div>
      </div>
      <noscript><style>{".reel,.reel-stage{height:auto!important;position:static!important;overflow:visible!important}.reel .reel-shot{position:relative!important;visibility:visible!important;--enter:1!important;--exit:0!important;min-height:max(660px,100svh)!important;background:var(--shot-bg)!important}.reel-backgrounds,.reel-controls{display:none!important}"}</style></noscript>
    </main>
  );
}
