"use client";

import Image from "next/image";
import Link from "next/link";
import { type MouseEvent, useEffect, useRef, useState } from "react";
import { Arrow } from "./site-chrome";
import "./reel.css";

const chapters = [
  "Meet Bodi",
  "Text Bodi a task",
  "Vision check-ins",
  "Nudge or block",
  "1 · Install Bodi",
  "2 · Connect your phone",
  "3 · Send your first task",
  "4 · Optional Vision",
  "Get started",
];

const SETUP_CHAPTER = 4;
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
  const [copyStatus, setCopyStatus] = useState("");
  function goToChapter(index: number) {
    const reel = film.current;
    const stage = reel?.querySelector<HTMLElement>(".reel-stage");
    if (!reel || !stage) return;
    const start = reel.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: start + (reel.offsetHeight - stage.offsetHeight) * index / (chapters.length - 1), behavior: "smooth" });
  }

  function goToSetup(event: MouseEvent<HTMLAnchorElement>) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    event.preventDefault();
    goToChapter(SETUP_CHAPTER);
  }

  async function copyChromeAddress() {
    try {
      await navigator.clipboard.writeText("chrome://extensions");
      setCopyStatus("Copied");
    } catch {
      setCopyStatus("Select the address to copy it.");
    }
  }

  return (
    <main className="reel" ref={film} id="top" aria-label="Bodi product film">
      <div className="reel-stage" data-chapter="0">
        <div className="reel-backgrounds" aria-hidden="true">
          {chapters.map((chapter, index) => <div className={`reel-background bg-${index}`} key={chapter} />)}
        </div>

        <div className="reel-hud">
          <a href="#top" className="reel-wordmark" aria-label="Bodi, beginning of the film">bodi<span>.</span></a>
          <div>
            <a className="reel-setup-link" href="#start-here" onClick={goToSetup}>Skip to setup</a>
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
            <p>Text what you need to do. Bodi sets up your work and helps you get back to it when you drift.</p>
          </div>
        </article>

        <article className="reel-shot reel-phone">
          <div className="reel-art phone-art" aria-hidden="true">
            <div className="phone-device">
              <div className="phone-camera" />
              <div className="phone-contact"><Image src="/bodi/brand/brand-mark-small-256.webp" width={42} height={42} alt="" /> Bodi</div>
              <div className="phone-message sent">Help me plan 25 minutes for my essay.</div>
              <div className="phone-message received">I’ve drafted a workspace. Reply READY to open it in Chrome.</div>
              <div className="phone-message sent">READY</div>
            </div>
          </div>
          <div className="reel-copy">
            <p className="reel-overline">TEXT TO SET UP</p>
            <h2><TypeCue>Text it.</TypeCue><TypeCue><em>Open it.</em></TypeCue></h2>
            <p>Send one message. Bodi turns it into a timer, useful tabs, and an outline. Reply <strong>READY</strong> to open your workspace in paired Chrome.</p>
          </div>
        </article>

        <article className="reel-shot reel-vision reel-vision-feature">
          <div className="reel-art track-art" aria-hidden="true">
            <div className="track-preview">
              <Image src="/bodi/scene/reel-bodi.webp" width={1026} height={1000} alt="" />
              <div className="track-corners"><i /><i /><i /><i /></div>
              <div className="track-point" />
            </div>
            <div className="track-caption"><i /> Bodi · Ready to get back to work?</div>
          </div>
          <div className="reel-copy">
            <p className="reel-overline">VISION CHECK-INS</p>
            <h2><TypeCue>Drift a little?</TypeCue><TypeCue><em>Bodi checks in.</em></TypeCue></h2>
            <p>Calibrated Vision notices sustained look-away or likely phone use. It can send a gentle text to your linked phone. Your camera video stays on your computer.</p>
          </div>
        </article>

        <article className="reel-shot reel-drift">
          <div className="reel-art drift-art" aria-hidden="true">
            <div className="drift-tab drift-tab-one"><span>Distracting tab</span><i /><i /><i /></div>
            <aside className="drift-notice">
              <Image src="/bodi/brand/brand-mark-small-256.webp" width={50} height={50} alt="" />
              <div><small>Bodi · check-in</small><strong>Ready to get back to work?</strong></div>
            </aside>
          </div>
          <div className="reel-copy">
            <p className="reel-overline">DISTRACTION CONTROL</p>
            <h2><TypeCue>Find your</TypeCue><TypeCue><em>way back.</em></TypeCue></h2>
            <p>Choose a gentle nudge or block off-task sites. Back to work closes the distracting tab and switches you back to your working tab.</p>
            <a className="reel-step-action" href="#start-here" onClick={goToSetup}>Set up Bodi <Arrow /></a>
          </div>
        </article>

        <article className="reel-shot reel-chrome reel-setup-shot" id="start-here">
          <div className="reel-art chrome-art" aria-hidden="true">
            <div className="chrome-sheet">
              <div className="chrome-address"><i /><i /><i /><span>chrome://extensions</span></div>
              <div className="chrome-switch"><span>Developer mode</span><i /></div>
              <div className="chrome-load">Load unpacked <Arrow /></div>
              <div className="chrome-identity"><Image src="/bodi/brand/brand-mark-small-256.webp" width={55} height={55} alt="" /><span>Bodi</span></div>
            </div>
          </div>
          <div className="reel-copy">
            <p className="reel-overline">01 / INSTALL</p>
            <h2><TypeCue>Add Bodi</TypeCue><TypeCue><em>to Chrome.</em></TypeCue></h2>
            <ol className="reel-step-list">
              <li><a className="reel-step-action" href="/downloads/bodi-extension.zip" download>Download Bodi <Arrow direction="down" /></a><span>Unzip the downloaded folder.</span></li>
              <li><strong>Turn on Developer mode.</strong><span className="reel-chrome-address">Open <code>chrome://extensions</code> <button type="button" className="reel-copy-address" onClick={copyChromeAddress} aria-label="Copy Chrome extensions address">{copyStatus === "Copied" ? "Copied" : "Copy"}</button></span><span className="sr-only" role="status">{copyStatus}</span></li>
              <li><strong>Choose Load unpacked.</strong><span>Select the unzipped Bodi folder.</span></li>
            </ol>
          </div>
        </article>

        <article className="reel-shot reel-connect reel-setup-shot">
          <div className="reel-art link-art" aria-hidden="true">
            <div className="link-frame">
              <Image src="/bodi/brand/brand-mark-small-256.webp" width={60} height={60} alt="" />
              <strong>Connect phone</strong>
              <span>Scan from your phone</span>
              <div className="link-symbol"><i /><i /><i /></div>
            </div>
          </div>
          <div className="reel-copy">
            <p className="reel-overline">02 / CONNECT</p>
            <h2><TypeCue>Link your</TypeCue><TypeCue><em>phone.</em></TypeCue></h2>
            <ol className="reel-step-list">
              <li><strong>Start a session.</strong><span>Open Bodi in Chrome, enter a task, and click Lock in.</span></li>
              <li><strong>Scan the QR code.</strong><span>Choose Connect phone in the extension.</span></li>
              <li><strong>Send CONNECT.</strong><span>Open Messages or WhatsApp on your phone.</span></li>
            </ol>
          </div>
        </article>

        <article className="reel-shot reel-connect reel-setup-shot reel-first-text">
          <div className="reel-art link-art" aria-hidden="true">
            <div className="link-frame">
              <span>Your workspace is ready</span>
              <strong className="reel-ready-sample">READY</strong>
            </div>
          </div>
          <div className="reel-copy">
            <p className="reel-overline">03 / START WORK</p>
            <h2><TypeCue>Send your</TypeCue><TypeCue><em>first task.</em></TypeCue></h2>
            <ol className="reel-step-list">
              <li><strong>Text what you need to do.</strong><span>“Help me plan 25 minutes for my essay.”</span></li>
              <li><strong>Reply READY.</strong><span>Bodi opens the workspace in Chrome.</span></li>
            </ol>
          </div>
        </article>

        <article className="reel-shot reel-vision reel-setup-shot">
          <div className="reel-art track-art" aria-hidden="true">
            <div className="track-preview">
              <Image src="/bodi/scene/reel-bodi.webp" width={1026} height={1000} alt="" />
              <div className="track-corners"><i /><i /><i /><i /></div>
              <div className="track-point" />
            </div>
            <div className="track-caption"><i /> Calibrate your screen</div>
          </div>
          <div className="reel-copy">
            <p className="reel-overline">04 / OPTIONAL VISION</p>
            <h2><TypeCue>Follow</TypeCue><TypeCue><em>the dot.</em></TypeCue></h2>
            <ol className="reel-step-list">
              <li><strong>Open Bodi Vision.</strong><span>Turn on your camera in the Vision tab.</span></li>
              <li><strong>Calibrate your screen.</strong><span>Follow the dot for about 15 seconds.</span></li>
              <li><strong>Keep Vision open.</strong><span>Switch back to your work tab.</span></li>
            </ol>
          </div>
        </article>

        <article className="reel-shot reel-end">
          <div className="reel-art end-orbit" aria-hidden="true"><i /><i /></div>
          <div className="reel-copy">
            <h2><TypeCue>Ready to <em>focus?</em></TypeCue></h2>
            <div className="reel-end-links">
              <Link className="reel-primary" href="/focus#start">Start a session <Arrow /></Link>
              <a href="#start-here" onClick={goToSetup}>Review the steps <Arrow /></a>
              <a href="/downloads/bodi-extension.zip" download>Download extension <Arrow direction="down" /></a>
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
      <noscript><style>{".reel,.reel-stage{height:auto!important;position:static!important;overflow:visible!important}.reel .reel-shot{position:relative!important;visibility:visible!important;--enter:1!important;--exit:0!important;min-height:max(660px,100svh)!important;background:var(--shot-bg)!important}.reel-backgrounds,.reel-controls{display:none!important}"}</style></noscript>
    </main>
  );
}
