"use client";
import Image from "next/image";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { askExtension, useExtensionInstalled, useLive, useNow } from "../app-client";
import { api, ApiError, type Conns, type Status } from "../lib-client";
import { MIN_EXTENSION_VERSION, isExtensionOutdated } from "../../lib/extension-version";
import { PersonalityForm } from "../account/personality";
import "../app.css";

type Step = "welcome" | "personality" | "chrome" | "vision" | "phone" | "done";
const ORDER: Step[] = ["welcome", "personality", "chrome", "vision", "phone", "done"];
const STEPS: { id: Step; title: string; sub: string }[] = [
  { id: "welcome", title: "Welcome", sub: "What we'll set up" },
  { id: "personality", title: "Bodi's personality", sub: "How Bodi talks to you" },
  { id: "chrome", title: "Add to Chrome", sub: "Bodi's hands on your laptop" },
  { id: "vision", title: "Calibrate Vision", sub: "15 seconds, on-device" },
  { id: "phone", title: "Connect your phone", sub: "Text Bodi, get nudges" },
  { id: "done", title: "You're ready", sub: "Lock in" },
];
const SKIPPED = "bodi.onboarding.skipped";

export default function Onboarding() {
  const { me, live, missing, reload } = useLive(2500, { allowMissing: true });
  const conns = live?.connections ?? null;
  const [chosen, setStep] = useState<Step | null>(null);
  const [skipped, setSkipped] = useState<Step[]>(() => {
    try { return typeof window === "undefined" ? [] : JSON.parse(sessionStorage.getItem(SKIPPED) || "[]"); } catch { return []; }
  });
  const router = useRouter();
  const skip = (s: Step) => { const n = [...new Set([...skipped, s])]; setSkipped(n); sessionStorage.setItem(SKIPPED, JSON.stringify(n)); };

  const chromeDone = !!(conns?.extensionPaired && conns.extensionConnected);
  const visionDone = !!conns?.visionCalibrated;
  const phoneDone = !!conns?.phoneVerified;
  // Start at the first thing that still needs doing (returning users skip what's already working).
  // The first step is fixed once data arrives so it doesn't jump while the user reads it.
  const [first, setFirst] = useState<Step | null>(null);
  const start: Step | null = first ?? (missing ? "welcome" : !conns || !me ? null
    : !chromeDone && !me.onboarded ? "welcome" : !chromeDone ? "chrome" : !visionDone ? "vision" : !phoneDone ? "phone" : "done");
  if (start && !first) setFirst(start);
  const step = chosen ?? start;
  const passed = (s: Step) => step !== null && ORDER.indexOf(step) > ORDER.indexOf(s);
  const done: Record<Step, boolean> = { welcome: passed("welcome"), personality: passed("personality"), chrome: chromeDone, vision: visionDone, phone: phoneDone, done: false };

  const next = useCallback((from: Step) => {
    const after = ORDER.slice(ORDER.indexOf(from) + 1);
    setStep(after.find((s) => s === "done" || s === "personality" || !({ chrome: chromeDone, vision: visionDone, phone: phoneDone } as Record<string, boolean>)[s]) ?? "done");
  }, [chromeDone, visionDone, phoneDone]);

  // Move on by itself a moment after a step starts working.
  const autoFrom = useRef<Step | null>(null);
  useEffect(() => {
    if (!step || autoFrom.current === step) return;
    const ok = (step === "chrome" && chromeDone) || (step === "vision" && visionDone) || (step === "phone" && phoneDone);
    if (!ok) return;
    autoFrom.current = step;
    const t = setTimeout(() => next(step), 1400);
    return () => clearTimeout(t);
  }, [step, chromeDone, visionDone, phoneDone, next]);

  const finish = async () => {
    await api("/api/me", { method: "PATCH", body: { onboarded: true } }).catch(() => undefined);
    await reload(); // the dashboard reads this shared copy first, so it must already say onboarded
    sessionStorage.removeItem(SKIPPED);
    router.push("/dashboard");
  };

  return (
    <div className="onb">
      <div className="onb-top">
        <Link className="app-brand" href="/" aria-label="Bodi home">
          <Image src="/bodi/brand/brand-mark-small-256.webp" width={30} height={30} alt="" />
          <span>bodi<i>.</i></span>
        </Link>
        {missing ? <Link className="skip" href="/">Back to home</Link>
          : me?.onboarded ? <Link className="skip" href="/dashboard">Back to dashboard</Link>
          : <button type="button" className="skip" onClick={finish}>Finish later</button>}
      </div>
      <div className="onb-wrap">
        <ol className="onb-rail" aria-label="Setup steps">
          {STEPS.map((s, i) => {
            const state = s.id === step ? "current" : done[s.id] ? "done" : "todo";
            return (
              <li key={s.id} data-state={state} aria-current={state === "current" ? "step" : undefined}>
                <span>{done[s.id] && s.id !== step ? "✓" : skipped.includes(s.id) && s.id !== step ? "–" : i + 1}</span>
                <button type="button" disabled={missing} onClick={() => setStep(s.id)} style={{ textAlign: "left" }}>{s.title}<small>{s.sub}</small></button>
              </li>
            );
          })}
        </ol>
        {missing ? <div className="onb-card"><Welcome name="" fresh onNext={async () => { await reload(); next("welcome"); }} /></div>
          : !step || !me ? <div className="onb-card"><div className="app-loading" style={{ minHeight: 240 }}><i /><span>Loading your setup…</span></div></div> : (
          <div className="onb-card" key={step}>
            {step === "welcome" && <Welcome name={me.firstName} onNext={() => next("welcome")} />}
            {step === "personality" && <PersonalityStep saved={me.personality ?? ""} onSaved={reload} onNext={() => next("personality")} onSkip={() => { skip("personality"); next("personality"); }} />}
            {step === "chrome" && <ChromeStep conns={conns} done={chromeDone} onNext={() => next("chrome")} onSkip={() => { skip("chrome"); next("chrome"); }} />}
            {step === "vision" && <VisionStep conns={conns} chromeDone={chromeDone} done={visionDone} onNext={() => next("vision")} onSkip={() => { skip("vision"); next("vision"); }} />}
            {step === "phone" && <PhoneStep done={phoneDone} conns={conns} onNext={() => next("phone")} onSkip={() => { skip("phone"); next("phone"); }} />}
            {step === "done" && <Done conns={conns} onFinish={finish} onFix={setStep} />}
          </div>
        )}
      </div>
    </div>
  );
}

function Welcome({ name, fresh = false, onNext }: { name: string; fresh?: boolean; onNext: () => void | Promise<void> }) {
  const [nick, setNick] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // First visit: no sign-up, just an optional name and agreeing to the Terms.
  const begin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agree) return;
    setBusy(true); setError(null);
    try {
      await api("/api/start", { method: "POST", body: { name: nick, acceptTerms: true } });
      await onNext();
    } catch (err) {
      setError(err instanceof ApiError && err.status === 429 ? "Too many tries from here. Wait a little and try again." : "Couldn’t start Bodi. Check your connection and try again.");
      setBusy(false);
    }
  };
  return (
    <>
      <div className="onb-hero">
        <div>
          <p className="eyebrow">Welcome to Bodi</p>
          <h1>{name ? `Hi ${name}, let’s get you locked in.` : "Let’s get you locked in."}</h1>
          <p className="lede" style={{ marginTop: 10 }}>A few quick steps, about five minutes. No account needed: your sessions are saved in this browser. You can skip anything and come back later from the menu.</p>
        </div>
        <Image src="/bodi/mood/mood-encourage.webp" width={340} height={340} alt="" priority />
      </div>
      <ul className="onb-list">
        <li><b>☺</b><div><strong>Pick Bodi’s personality</strong><span>Chill friend, hype coach, strict coach or your own words. Changes how Bodi sounds in texts and chat.</span></div></li>
        <li><b>⌘</b><div><strong>Add Bodi to Chrome</strong><span>Opens the right tabs, runs your timer, blocks off-task pages and does things you ask.</span></div></li>
        <li><b>◎</b><div><strong>Calibrate Bodi Vision</strong><span>Notices when your phone comes out or your head drops. Runs on your laptop; video never leaves it.</span></div></li>
        <li><b>✆</b><div><strong>Connect your phone</strong><span>Text Bodi from anywhere, and get a nudge when you drift.</span></div></li>
      </ul>
      {fresh ? (
        <form className="onb-start" onSubmit={begin}>
          <div className="field">
            <label htmlFor="onb-name">What should Bodi call you? <span style={{ fontWeight: 500, color: "var(--mut)" }}>(optional)</span></label>
            <input id="onb-name" value={nick} onChange={(e) => setNick(e.target.value)} maxLength={80} autoComplete="given-name" placeholder="Your first name" />
          </div>
          <label className="agree">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} required />
            <span>I agree to Bodi’s <Link href="/terms" target="_blank">Terms of Service</Link> and <Link href="/privacy" target="_blank">Privacy Policy</Link>, and I’m 13 or older (or have a parent or guardian’s permission).</span>
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="onb-actions"><button className="btn-main" disabled={!agree || busy}>{busy ? <><span className="spin" aria-hidden="true" /> Starting</> : "Agree and get started"}</button></div>
        </form>
      ) : <div className="onb-actions"><button type="button" className="btn-main" onClick={() => void onNext()}>Let’s go</button></div>}
    </>
  );
}

function PersonalityStep({ saved, onSaved, onNext, onSkip }: { saved: string; onSaved: () => Promise<void>; onNext: () => void; onSkip: () => void }) {
  return (
    <>
      <div><p className="eyebrow">Make Bodi yours</p><h1>How should Bodi talk to you?</h1>
        <p className="lede" style={{ marginTop: 10 }}>Pick a vibe for texts and the lock-in chat. It changes how Bodi sounds, never what it can do. You can change it any time in Settings.</p></div>
      <PersonalityForm saved={saved} continueLabel="Continue" onSaved={async () => { await onSaved(); onNext(); }}
        extra={<button type="button" className="later" onClick={onSkip}>Skip for now</button>} />
    </>
  );
}

function ChromeStep({ conns, done, onNext, onSkip }: { conns: Conns | null; done: boolean; onNext: () => void; onSkip: () => void }) {
  const version = useExtensionInstalled();
  const [code, setCode] = useState<{ pairingCode: string; pairingExpiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const now = useNow();
  const newCode = useCallback(async () => {
    const r = await api<{ pairingCode: string; pairingExpiresAt: string }>("/api/pair/code", { method: "POST" });
    setCode(r);
    return r;
  }, []);
  const expired = !code || (now > 0 && Date.parse(code.pairingExpiresAt) <= now);
  const connect = async () => {
    setBusy(true); setError(null);
    try {
      const c = expired ? await newCode() : code!;
      const r = await askExtension("pair", { code: c.pairingCode });
      if (!r.ok) setError(r.error ?? "Chrome couldn't connect. Try again.");
    } catch (e) { setError(e instanceof ApiError ? e.message : "Couldn't reach Bodi. Try again."); }
    setBusy(false);
  };
  if (done) return (
    <>
      <p className="eyebrow">Step 1</p><h1>Chrome is connected.</h1>
      <div className="onb-status" data-tone="good"><span className="tick">✓</span>Bodi is running in this browser and checking in.</div>
      <div className="onb-actions"><button type="button" className="btn-main" onClick={onNext}>Continue</button></div>
    </>
  );
  return (
    <>
      <div><p className="eyebrow">Step 1</p><h1>Add Bodi to Chrome</h1>
        <p className="lede" style={{ marginTop: 10 }}>The extension is Bodi’s hands on your laptop: your timer, tabs, blocking and the agent all run there.</p></div>
      {version && isExtensionOutdated(version) ? (
        <>
          <div className="onb-status" data-tone="warn" role="status">Bodi {version} is installed, but connecting needs {MIN_EXTENSION_VERSION} or newer.</div>
          <ol className="onb-steps">
            <li><span><a className="link" href="/downloads/bodi-extension.zip" download>Download the latest Bodi</a> and unzip it.</span></li>
            <li><span>In <code>chrome://extensions</code>, remove the old Bodi, then click <strong>Load unpacked</strong> and pick the new folder.</span></li>
            <li><span>Reload this page. The connect button appears once the new version is found.</span></li>
          </ol>
        </>
      ) : version ? (
        <>
          <div className="onb-status" data-tone="good"><span className="tick">✓</span>Bodi {version} is installed in this browser.</div>
          <div className="onb-actions">
            <button type="button" className="btn-main" onClick={connect} disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" /> Connecting</> : "Connect this browser"}</button>
          </div>
          {conns?.extensionPaired && !conns.extensionConnected && <div className="onb-status"><span className="spin" aria-hidden="true" />Connected. Waiting for its first check-in…</div>}
        </>
      ) : (
        <>
          <ol className="onb-steps">
            <li><span><strong>Download Bodi</strong> and unzip it. <a className="link" href="/downloads/bodi-extension.zip" download>Download the extension</a></span></li>
            <li><span>Open <code>chrome://extensions</code>, turn on <strong>Developer mode</strong> (top right), then click <strong>Load unpacked</strong> and pick the unzipped folder.</span></li>
            <li><span>Come back to this tab. It notices the extension and the button to connect appears here.</span></li>
          </ol>
          <div className="onb-status"><span className="spin" aria-hidden="true" />Looking for the extension in this browser…</div>
          <details>
            <summary className="link" style={{ textDecoration: "none", fontSize: 14 }}>Installed it in a different browser profile? Pair with a code</summary>
            <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
              <p style={{ fontSize: 14, color: "var(--ink2)" }}>Click the Bodi icon in that browser, choose <em>Pair with a code</em> and paste this. It works once and lasts five minutes.</p>
              <div className="code-box">
                {code && !expired ? <code>{code.pairingCode}</code> : <span style={{ color: "var(--mut)", fontSize: 14 }}>No code yet</span>}
                {code && !expired
                  ? <button type="button" className="btn-quiet" onClick={async () => { await navigator.clipboard.writeText(code.pairingCode).catch(() => undefined); setCopied(true); setTimeout(() => setCopied(false), 1600); }}>{copied ? "Copied" : "Copy"}</button>
                  : <button type="button" className="btn-quiet" onClick={() => void newCode()}>Get a code</button>}
              </div>
            </div>
          </details>
        </>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="onb-actions"><button type="button" className="later" onClick={onSkip}>I’ll do this later</button></div>
    </>
  );
}

function VisionStep({ conns, chromeDone, done, onNext, onSkip }: { conns: Conns | null; chromeDone: boolean; done: boolean; onNext: () => void; onSkip: () => void }) {
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setError(null);
    const r = await askExtension("open_vision");
    if (r.ok) setOpened(true); else setError(r.error ?? "Couldn't open Bodi Vision.");
  };
  if (done) return (
    <>
      <p className="eyebrow">Step 2</p><h1>Vision is calibrated.</h1>
      <div className="onb-status" data-tone="good"><span className="tick">✓</span>{conns?.visionEnabled ? "Vision is watching for your phone and head angle." : "Calibration saved. Turn Vision on from the Bodi icon whenever you lock in."}</div>
      <div className="onb-actions"><button type="button" className="btn-main" onClick={onNext}>Continue</button></div>
    </>
  );
  return (
    <>
      <div><p className="eyebrow">Step 2</p><h1>Calibrate Bodi Vision</h1>
        <p className="lede" style={{ marginTop: 10 }}>Vision uses your webcam to notice a phone in your hand or your head dropping. Everything runs on your laptop. No video, images or face data ever leave it.</p></div>
      <div className="vision-demo" aria-hidden="true"><i /><span>Follow the dot</span></div>
      <ol className="onb-steps">
        <li><span>Open Bodi Vision. It opens in its own tab.</span></li>
        <li><span>Turn on the camera and allow access.</span></li>
        <li><span>Press <strong>Calibrate</strong>. In the new tab, choose <strong>Begin calibration</strong> and follow the dot for 15 seconds. Return to Vision and resume.</span></li>
      </ol>
      {!chromeDone ? <div className="onb-status" data-tone="warn">Connect Chrome first (step 1). Vision lives in the extension.</div> : (
        <div className="onb-actions">
          <button type="button" className="btn-main" onClick={open}>{opened ? "Open Vision again" : "Open Bodi Vision"}</button>
        </div>
      )}
      {opened && <div className="onb-status"><span className="spin" aria-hidden="true" />Waiting for calibration to finish…</div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="onb-actions"><button type="button" className="later" onClick={onSkip}>Skip Vision for now</button></div>
    </>
  );
}

function PhoneStep({ done, conns, onNext, onSkip }: { done: boolean; conns: Conns | null; onNext: () => void; onSkip: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [invite, setInvite] = useState<{ url: string; expiresAt: string } | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "unavailable" | "error">("loading");
  const now = useNow();
  const make = useCallback(async () => {
    setState("loading");
    try {
      const { code, expiresAt } = await api<{ code: string; expiresAt: string }>("/api/phone/invite", { method: "POST" });
      const url = new URL("/connect", location.origin); url.hash = code;
      setInvite({ url: url.href, expiresAt }); setState("ready");
    } catch (e) { setState(e instanceof ApiError && e.status === 503 ? "unavailable" : "error"); }
  }, []);
  const started = useRef(false);
  useEffect(() => {
    if (done || started.current) return;
    started.current = true;
    api<Status>("/api/status").then((s) => {
      setStatus(s);
      if (s.messagingChannels?.messages || s.messagingChannels?.whatsapp || s.liveMessaging) void make(); else setState("unavailable");
    }).catch(() => setState("error"));
  }, [done, make]);
  const expired = invite && now > 0 && Date.parse(invite.expiresAt) <= now;
  void status;
  if (done) return (
    <>
      <p className="eyebrow">Step 3</p><h1>Your phone is connected.</h1>
      <div className="onb-status" data-tone="good"><span className="tick">✓</span>Bodi will text you here{conns?.phoneLast4 ? ` (number ending ${conns.phoneLast4})` : ""}. Reply STOP any time to disconnect.</div>
      <div className="onb-actions"><button type="button" className="btn-main" onClick={onNext}>Continue</button></div>
    </>
  );
  return (
    <>
      <div><p className="eyebrow">Step 3</p><h1>Connect your phone</h1>
        <p className="lede" style={{ marginTop: 10 }}>Text Bodi what you need from anywhere (“set up my laptop for bio revision, 45 min”), and get a nudge when you drift.</p></div>
      {state === "unavailable" ? (
        <div className="onb-status" data-tone="warn">Texting isn’t available on this Bodi site yet. Everything else works, and check-ins show on your laptop instead.</div>
      ) : (
        <div className="qr-row">
          <div className="qr">{invite && !expired ? <QRCodeSVG value={invite.url} size={176} level="M" marginSize={1} title="Scan to connect your phone" /> : state === "error" ? "Couldn’t make a code" : expired ? "Code expired" : "Making your code…"}</div>
          <ol className="onb-steps">
            <li><span>Scan the code with your phone’s camera.</span></li>
            <li><span>Pick iMessage or WhatsApp and send the <strong>CONNECT</strong> message it opens. Don’t edit it.</span></li>
            <li><span>Bodi texts you back to confirm. Reply <strong>STOP</strong> any time to disconnect.</span></li>
          </ol>
        </div>
      )}
      {(expired || state === "error") && <div className="onb-actions"><button type="button" className="btn-quiet" onClick={make}>Make a new code</button></div>}
      {state === "ready" && !expired && <div className="onb-status"><span className="spin" aria-hidden="true" />{conns?.phonePending ? "Got your number. Finishing up…" : "Waiting for your CONNECT text…"}</div>}
      {invite && !expired && <small style={{ color: "var(--mut)", fontSize: 13 }}>On your phone already? <a className="link" href={invite.url}>Open the connect link</a>. The code lasts 10 minutes.</small>}
      <div className="onb-actions"><button type="button" className="later" onClick={onSkip}>{state === "unavailable" ? "Continue" : "Skip for now"}</button></div>
    </>
  );
}

function Done({ conns, onFinish, onFix }: { conns: Conns | null; onFinish: () => void; onFix: (s: Step) => void }) {
  const items: { id: Step; label: string; on: boolean; off: string }[] = [
    { id: "chrome", label: "Chrome", on: !!(conns?.extensionPaired && conns.extensionConnected), off: "Not connected: the timer runs on this site only." },
    { id: "vision", label: "Bodi Vision", on: !!conns?.visionCalibrated, off: "Not calibrated: no phone or posture check-ins." },
    { id: "phone", label: "Phone", on: !!conns?.phoneVerified, off: "Not connected: nudges show on your laptop." },
  ];
  return (
    <>
      <div className="onb-hero">
        <div><p className="eyebrow">All set</p><h1>You’re ready to lock in.</h1>
          <p className="lede" style={{ marginTop: 10 }}>Your dashboard keeps every session. Start one there, and Bodi takes it from your laptop.</p></div>
        <Image src="/bodi/mood/mood-celebrate.webp" width={340} height={340} alt="" />
      </div>
      <ul className="setup-list">
        {items.map((i) => (
          <li key={i.id} data-on={i.on}><b>{i.on ? "✓" : "–"}</b><div><strong>{i.label}</strong><span>{i.on ? "Ready" : i.off}</span></div>
            {!i.on && <button type="button" className="link" onClick={() => onFix(i.id)} style={{ fontSize: 13 }}>Set up</button>}</li>
        ))}
      </ul>
      <div className="onb-actions"><button type="button" className="btn-main" onClick={onFinish}>Go to my dashboard</button></div>
    </>
  );
}
