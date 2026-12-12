"use client";
// Gated onboarding. Every step is checked against the live session API, so the
// next step unlocks only when Bodi can actually see the previous one working.
import { QRCodeSVG } from "qrcode.react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Arrow } from "../site-chrome";
import OpenStudio from "../open-studio";
import { api, ApiError, type Conns, event, type PubSession, type Status, store, type Stored } from "../lib-client";

const PROGRESS_KEY = "bodi.setup";
interface Progress { phoneSkipped?: boolean; firstTask?: string; firstSentAt?: string; }
const readProgress = (): Progress => { try { return JSON.parse(sessionStorage.getItem(PROGRESS_KEY) || "{}"); } catch { return {}; } };
const writeProgress = (p: Progress) => sessionStorage.setItem(PROGRESS_KEY, JSON.stringify(p));

function useCopy() {
  const [copied, setCopied] = useState("");
  const copy = async (key: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(c => (c === key ? "" : c)), 1800); }
    catch { setCopied(`${key}:fail`); }
  };
  return { copied, copy };
}

function Waiting({ children }: { children: ReactNode }) {
  return <p className="wiz-wait" role="status"><i aria-hidden="true" />{children}</p>;
}

export default function SetupWizard() {
  const [stored, setStored] = useState<Stored | null>(null);
  const [conns, setConns] = useState<Conns | null>(null);
  const [session, setSession] = useState<PubSession | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [progress, setProgressState] = useState<Progress>({});
  const [error, setError] = useState<string | null>(null);
  const booted = useRef(false);

  const setProgress = (patch: Progress) => setProgressState(p => { const n = { ...p, ...patch }; writeProgress(n); return n; });

  const createSession = useCallback(async () => {
    const r = await api<{ sessionId: string; token: string; session: PubSession; pairingCode: string; pairingExpiresAt: string }>(
      "/api/session", { method: "POST", body: { task: "Setting up Bodi", duration: 25 } });
    const st: Stored = { token: r.token, sessionId: r.sessionId, pairingCode: r.pairingCode, pairingExpiresAt: r.pairingExpiresAt };
    store.set(st);
    writeProgress({});
    setProgressState({});
    setStored(st);
    setSession(r.session);
    return st;
  }, []);

  const refresh = useCallback(async (st: Stored) => {
    try {
      const r = await api<{ session: PubSession; connections: Conns }>("/api/session", { token: st.token });
      setSession(r.session);
      setConns(r.connections);
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 404)) { store.clear(); await createSession(); }
      else setError("Can’t reach Bodi right now. Retrying…");
    }
  }, [createSession]);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    setProgressState(readProgress());
    api<Status>("/api/status").then(setStatus).catch(() => setStatus(null));
    const existing = store.get();
    if (existing) setStored(existing);
    else createSession().catch(() => setError("Couldn’t start a setup session. Refresh to try again."));
  }, [createSession]);

  useEffect(() => {
    if (!stored) return;
    void refresh(stored);
    const id = setInterval(() => { if (document.visibilityState === "visible") void refresh(stored); }, 2500);
    return () => clearInterval(id);
  }, [stored, refresh]);

  const messaging = !!(status?.messagingChannels?.messages || status?.messagingChannels?.whatsapp || status?.liveMessaging);
  const paired = !!(conns?.extensionPaired && conns.extensionConnected);
  const visionReady = !!(conns?.visionCalibrated || conns?.visionEnabled);
  const phoneReady = !!conns?.phoneVerified || (!!progress.phoneSkipped && status !== null && !messaging);
  const firstDone = !!(session && progress.firstTask && progress.firstSentAt && session.status === "active"
    && session.task === progress.firstTask && Date.parse(session.startedAt) >= Date.parse(progress.firstSentAt) - 5000);
  const done = [paired, paired && visionReady, paired && visionReady && phoneReady, paired && visionReady && phoneReady && firstDone];
  const current = done.findIndex(d => !d);
  const allDone = current === -1;

  // When the last step lands, bring the finish card into view and put focus on Open Focus Studio.
  const studioLink = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (!allDone) return;
    const link = studioLink.current;
    if (!link) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    link.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    link.focus({ preventScroll: true });
  }, [allDone]);

  const steps: { title: string; why: string; doneText: string; body: ReactNode }[] = [
    {
      title: "Add Bodi to Chrome",
      why: "The extension is Bodi’s hands on your laptop. It opens tabs, runs the timer and blocks off-task sites.",
      doneText: "Chrome is paired and checking in.",
      body: stored && <InstallStep stored={stored} setStored={setStored} conns={conns} />,
    },
    {
      title: "Calibrate Bodi Vision",
      why: "Vision tracks your head angle, gaze and whether a phone is in your hand, all on your laptop. Calibration teaches it where your screen is.",
      doneText: conns?.visionCalibrated ? "Vision is calibrated." : "Vision is running.",
      body: <VisionStep />,
    },
    {
      title: "Connect your phone",
      why: "This is how you text Bodi tasks, and how Bodi texts you when you drift.",
      doneText: conns?.phoneVerified ? `Phone connected${conns.phoneLast4 ? ` (ending ${conns.phoneLast4})` : ""}.` : "Skipped: texting isn’t switched on here.",
      body: stored && <PhoneStep stored={stored} status={status} messaging={messaging} pending={!!conns?.phonePending}
        onSkip={() => setProgress({ phoneSkipped: true })} />,
    },
    {
      title: "Start your first session",
      why: "Give Bodi a real task. It starts the timer on your laptop and begins watching for drift.",
      doneText: `Focusing on “${session?.task ?? ""}”.`,
      body: stored && <FirstStep stored={stored} extensionAlive={!!conns?.extensionConnected}
        onSent={(task, sentAt) => setProgress({ firstTask: task, firstSentAt: sentAt })} />,
    },
  ];

  return (
    <section className="wiz" aria-label="Setup steps">
      <ol className="wiz-rail" aria-hidden="true">
        {steps.map((s, i) => <li key={s.title} data-state={done[i] ? "done" : i === current ? "current" : "locked"}><span>{done[i] ? "✓" : i + 1}</span>{s.title}</li>)}
      </ol>
      {error && <p className="wiz-error" role="alert">{error}</p>}
      <ol className="wiz-steps">
        {steps.map((s, i) => {
          const state = done[i] ? "done" : i === current ? "current" : "locked";
          return (
            <li key={s.title} className="wiz-step" data-state={state} aria-current={state === "current" ? "step" : undefined}>
              <header>
                <span className="wiz-num" aria-hidden="true">{state === "done" ? "✓" : i + 1}</span>
                <div>
                  <h2>{s.title}</h2>
                  <p>{state === "done" ? s.doneText : state === "locked" ? `Unlocks after step ${i}.` : s.why}</p>
                </div>
                <span className="wiz-badge">{state === "done" ? "Done" : state === "current" ? "Now" : "Locked"}</span>
              </header>
              {state === "current" && <div className="wiz-body">{s.body}</div>}
            </li>
          );
        })}
      </ol>
      {allDone && (
        <div className="wiz-finish">
          <h2>You’re set up.</h2>
          <p>Bodi is running your first session. Try texting it something like <q>set up my laptop for biology revision, 45 min</q> and watch your laptop do it.</p>
          <div className="wiz-actions">
            <OpenStudio ref={studioLink} className="site-button wiz-studio">Open Focus Studio <Arrow /></OpenStudio>
          </div>
        </div>
      )}
    </section>
  );
}

function InstallStep({ stored, setStored, conns }: { stored: Stored; setStored: (s: Stored) => void; conns: Conns | null }) {
  const { copied, copy } = useCopy();
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setNow(Date.now()); const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const left = stored.pairingExpiresAt ? Date.parse(stored.pairingExpiresAt) - now : 0;
  const expired = !stored.pairingCode || left <= 0;
  const newCode = async () => {
    setBusy(true);
    try {
      const r = await api<{ pairingCode: string; pairingExpiresAt: string }>("/api/pair/code", { method: "POST", token: stored.token });
      const st = { ...stored, pairingCode: r.pairingCode, pairingExpiresAt: r.pairingExpiresAt };
      store.set(st); setStored(st);
    } finally { setBusy(false); }
  };
  const mins = Math.floor(Math.max(0, left) / 60000), secs = Math.floor(Math.max(0, left) / 1000) % 60;
  return (
    <>
      <p className="wiz-store-note"><span>Coming soon</span>Bodi will be on the Chrome Web Store shortly, so you can install it in one click. Until then, add it by hand below.</p>
      <ol className="wiz-tasks">
        <li><strong>Download Bodi</strong> and unzip it.<a className="wiz-btn" href="/downloads/bodi-extension.zip" download>Download extension <Arrow direction="down" /></a></li>
        <li><strong>Open</strong> <code>chrome://extensions</code> in desktop Chrome and turn on <strong>Developer mode</strong> (top right).
          <button type="button" className="wiz-mini" onClick={() => copy("chrome", "chrome://extensions")}>{copied === "chrome" ? "Copied" : "Copy address"}</button></li>
        <li><strong>Click Load unpacked</strong> and pick the unzipped Bodi folder. Pin Bodi from the puzzle-piece menu.</li>
        <li><strong>Pair it.</strong> Click the Bodi icon, open <em>Started on the website? Pair with a code</em>, and paste this code:
          <div className="wiz-code">
            {expired ? <span className="wiz-code-empty">Code expired</span> : <code>{stored.pairingCode}</code>}
            {expired
              ? <button type="button" className="wiz-btn" disabled={busy} onClick={newCode}>{busy ? "Getting code…" : "Get a new code"}</button>
              : <button type="button" className="wiz-btn" onClick={() => copy("code", stored.pairingCode!)}>{copied === "code" ? "Copied" : "Copy code"}</button>}
          </div>
          {!expired && now > 0 && <small className="wiz-hint">Single use · expires in {mins}:{String(secs).padStart(2, "0")} · <button type="button" className="wiz-link" onClick={newCode} disabled={busy}>new code</button></small>}
        </li>
      </ol>
      {conns?.extensionPaired && !conns.extensionConnected
        ? <Waiting>Paired. Waiting for the extension’s first check-in…</Waiting>
        : <Waiting>Waiting for Chrome to pair. This step completes on its own.</Waiting>}
    </>
  );
}

function VisionStep() {
  return (
    <>
      <ol className="wiz-tasks">
        <li><strong>Click the Bodi icon</strong> in Chrome, then <strong>Open Bodi Vision</strong>. It opens in its own tab.</li>
        <li><strong>Turn on the camera</strong> and allow access. The face, pose and phone models run on your laptop; video never leaves it.</li>
        <li><strong>Click Calibrate</strong> and follow the dot around your screen for about 15 seconds.</li>
        <li><strong>Leave the Vision tab open</strong> and come back to this one.</li>
      </ol>
      <div className="wiz-vision" aria-hidden="true">
        <div className="wiz-vision-frame"><i className="wiz-dot" /><span>Look at the dot</span></div>
        <ul><li>Head angle</li><li>Gaze</li><li>Phone in hand</li></ul>
      </div>
      <Waiting>Waiting for Bodi Vision to report in…</Waiting>
    </>
  );
}

function PhoneStep({ stored, status, messaging, pending, onSkip }: { stored: Stored; status: Status | null; messaging: boolean; pending: boolean; onSkip: () => void }) {
  const [invite, setInvite] = useState<{ url: string; expiresAt: string } | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "unavailable" | "error">("idle");
  const [now, setNow] = useState(0);
  const requested = useRef(false);
  const make = useCallback(async () => {
    setState("loading");
    try {
      const { code, expiresAt } = await api<{ code: string; expiresAt: string }>("/api/phone/invite", { method: "POST", token: stored.token });
      const url = new URL("/connect", window.location.origin);
      url.hash = code;
      setInvite({ url: url.href, expiresAt });
      setState("idle");
    } catch (e) {
      setState(e instanceof ApiError && e.status === 503 ? "unavailable" : "error");
    }
  }, [stored.token]);
  useEffect(() => {
    if (status === null || requested.current) return;
    requested.current = true;
    if (messaging) void make(); else setState("unavailable");
  }, [status, messaging, make]);
  useEffect(() => { setNow(Date.now()); const id = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(id); }, []);
  const expired = invite && now > 0 && Date.parse(invite.expiresAt) <= now;

  if (state === "unavailable") return (
    <div className="wiz-unavailable">
      <p><strong>Texting isn’t switched on for this Bodi site yet.</strong> Bodi needs a texting number before your phone can connect, and this site doesn’t have one configured. That’s a server setting, not something wrong with your phone.</p>
      <p>If this is your deployment, add <code>LINQ_API_KEY</code>, <code>LINQ_PHONE_NUMBER</code>, <code>LINQ_WEBHOOK_SECRET</code> and <code>LIVE_MESSAGING=true</code> in your host’s environment settings and redeploy (details under <a className="wiz-link" href="#selfhost">Hosting Bodi yourself</a> below). This step then turns into a QR code.</p>
      <p>You can carry on now. Vision, blocking and the agent all work without texting; check-ins show on your laptop instead.</p>
      <button type="button" className="wiz-btn" onClick={onSkip}>Continue without texting <Arrow /></button>
    </div>
  );
  return (
    <>
      <div className="wiz-phone">
        <div className="wiz-qr">
          {invite && !expired ? <QRCodeSVG value={invite.url} size={168} level="M" marginSize={2} title="Scan to connect your phone" /> : <span>{state === "loading" ? "Making your code…" : "Code expired"}</span>}
        </div>
        <ol className="wiz-tasks">
          <li><strong>Scan this</strong> with your phone’s camera.</li>
          <li><strong>Send the CONNECT message</strong> it opens in Messages or WhatsApp. Don’t edit it.</li>
          <li><strong>Bodi texts you back</strong> to confirm. Reply STOP any time to disconnect.</li>
        </ol>
      </div>
      {(expired || state === "error") && <button type="button" className="wiz-btn" onClick={make}>Make a new code</button>}
      {invite && !expired && <small className="wiz-hint">On your phone already? <a className="wiz-link" href={invite.url}>Open the connect link</a>. Code expires in 10 minutes.</small>}
      <Waiting>{pending ? "Got your number. Finishing verification…" : "Waiting for your CONNECT text…"}</Waiting>
    </>
  );
}

function FirstStep({ stored, extensionAlive, onSent }: { stored: Stored; extensionAlive: boolean; onSent: (task: string, sentAt: string) => void }) {
  const [task, setTask] = useState("");
  const [duration, setDuration] = useState(25);
  const [sent, setSent] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = task.replace(/\s+/g, " ").trim();
    if (!t) return;
    const sentAt = new Date().toISOString();
    setNote(null);
    try {
      if (extensionAlive) await api("/api/commands", { method: "POST", token: stored.token, body: { type: "start_focus", payload: { task: t, duration } } });
      else await event(stored.token, "session_started", { task: t, duration });
      onSent(t, sentAt);
      setSent(true);
    } catch (err) { setNote((err as Error).message); }
  };
  return (
    <>
      <form className="wiz-first" onSubmit={start}>
        <label htmlFor="wiz-task">What are you working on?</label>
        <input id="wiz-task" value={task} onChange={e => setTask(e.target.value)} maxLength={200} placeholder="Biology revision: cell respiration" required disabled={sent} />
        <div className="wiz-seg" role="radiogroup" aria-label="Length">
          {[25, 45, 60].map(m => <button type="button" role="radio" aria-checked={duration === m} key={m} onClick={() => setDuration(m)} disabled={sent}>{m} min</button>)}
        </div>
        <button className="site-button" disabled={sent || !task.trim()}>Lock in <Arrow /></button>
      </form>
      {note && <p className="wiz-error" role="alert">{note}</p>}
      {sent && <Waiting>Sent to your laptop. Waiting for Chrome to start the timer…</Waiting>}
    </>
  );
}
