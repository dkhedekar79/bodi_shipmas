"use client";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { api, ApiError, Conns, describe, event, fmt, plannerNames, PlanResponse, PubEvent, PubSession, Status, store, Stored } from "./lib-client";
import { PlannerBadge } from "./nebius-demo";

type Live = { stored: Stored; session: PubSession; events: PubEvent[]; conns: Conns | null };
type Local = { task: string; duration: number; startedAt: number; endsAt: number; status: PubSession["status"] };

const PRESETS = [25, 45, 90];

export default function LiveApp({ status, intro }: { status: Status | null; intro?: ReactNode }) {
  const [live, setLive] = useState<Live | null>(null);
  const [local, setLocal] = useState<Local | null>(null); // degraded mode
  const [now, setNow] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [degraded, setDegraded] = useState(false);
  const [restored, setRestored] = useState(false);

  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);

  const refresh = useCallback(async (st: Stored) => {
    try {
      const r = await api<{ session: PubSession; events: PubEvent[]; connections: Conns }>("/api/session", { token: st.token });
      setLive({ stored: st, session: r.session, events: r.events, conns: r.connections });
      setDegraded(false);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) { store.clear(); setLive(null); setError("Your guest session expired. Start a new one."); }
      else setDegraded(true);
    }
  }, []);

  // Restore session from sessionStorage.
  useEffect(() => { const st = store.get(); if (st) refresh(st).finally(() => setRestored(true)); else setRestored(true); }, [refresh]);

  // Poll every 4s while live; stop on unmount.
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => refresh(live.stored), 4000);
    return () => clearInterval(t);
  }, [live?.stored, refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async (task: string, duration: number) => {
    setError(null);
    try {
      const r = await api<{ sessionId: string; token: string; session: PubSession; pairingCode: string; pairingExpiresAt: string }>("/api/session", { method: "POST", body: { task, duration } });
      const st = { token: r.token, sessionId: r.sessionId, pairingCode: r.pairingCode, pairingExpiresAt: r.pairingExpiresAt };
      store.set(st);
      setLive({ stored: st, session: r.session, events: [], conns: null });
      refresh(st);
    } catch (e) {
      if (e instanceof ApiError && e.status < 500 && e.status !== 429) { setError(e.message); return; }
      // Never block first use on the backend: fall back to a local timer.
      const t = Date.now();
      setLocal({ task, duration, startedAt: t, endsAt: t + duration * 60_000, status: "active" });
      setDegraded(true);
    }
    setTimeout(() => document.getElementById("dashboard")?.scrollIntoView({ behavior: "smooth" }), 50);
  };

  // Web-only timer transitions (no extension heartbeat): focus end -> break_started; break end -> break_ended.
  const sent = useRef<string>("");
  useEffect(() => {
    if (!live || live.conns?.extensionConnected) return;
    const s = live.session;
    const ended = Date.parse(s.endsAt) <= now;
    const key = `${s.status}:${s.endsAt}`;
    if (!ended || sent.current === key) return;
    if (s.status === "active") { sent.current = key; event(live.stored.token, "break_started", { duration: 5 }).then(() => refresh(live.stored)).catch(() => {}); }
    else if (s.status === "break") { sent.current = key; event(live.stored.token, "break_ended").then(() => refresh(live.stored)).catch(() => {}); }
  }, [now, live, refresh]);

  useEffect(() => {
    if (!local || local.endsAt > now) return;
    if (local.status === "active") setLocal({ ...local, status: "break", endsAt: now + 5 * 60_000 });
    else if (local.status === "break") setLocal({ ...local, status: "completed" });
  }, [now, local]);

  const stop = async () => {
    if (local) { setLocal({ ...local, status: "stopped", endsAt: Date.now() }); return; }
    if (!live) return;
    try {
      if (live.conns?.extensionConnected) await api("/api/commands", { method: "POST", token: live.stored.token, body: { type: "stop_focus", payload: {} } });
      else await event(live.stored.token, "session_stopped");
    } catch (e) {
      // Extension went quiet between polls: fall back to a direct stop.
      if (e instanceof ApiError && e.status === 409) await event(live.stored.token, "session_stopped").catch(() => {});
    }
    refresh(live.stored);
  };

  const reset = () => { store.clear(); setLive(null); setLocal(null); setDegraded(false); sent.current = ""; };

  return (
    <>
      <section id="top" className="hero">
        <div className="wrap pt-20 pb-16 sm:pt-28">
          {intro}
          <StartForm onStart={start} error={error} disabled={!restored} hasSession={!!(live || local)} onReset={reset} />
        </div>
      </section>
      {(live || local) && (
        <section id="dashboard" className="wrap scroll-mt-20 pb-20">
          {degraded && (
            <div className="mb-4 rounded-lg border border-amber-300/25 bg-amber-400/10 p-3 text-sm text-amber-200">
              Degraded mode: the server can&apos;t be reached right now. {local ? "Your timer runs locally in this tab; pairing and texts are unavailable." : "Showing the last known state and retrying."}
            </div>
          )}
          <Dashboard live={live} local={local} now={now} onStop={stop} />
          {live && <Connect live={live} status={status} onChange={() => refresh(live.stored)} />}
        </section>
      )}
    </>
  );
}

function StartForm({ onStart, error, disabled, hasSession, onReset }: { onStart: (t: string, d: number) => void; error: string | null; disabled: boolean; hasSession: boolean; onReset: () => void }) {
  const [task, setTask] = useState("");
  const [dur, setDur] = useState(25);
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const duration = custom ? Number(custom) : dur;
  const valid = task.trim().length > 0 && task.length <= 200 && Number.isInteger(duration) && duration >= 1 && duration <= 90;
  return (
    <form id="start" className="card mx-auto mt-10 max-w-xl scroll-mt-24 space-y-4 p-6 shadow-2xl shadow-black/40" onSubmit={async (e) => { e.preventDefault(); if (!valid) return; setBusy(true); await onStart(task.trim(), duration); setBusy(false); }}>
      <div className="flex items-center justify-between">
        <h2 className="font-sans text-base font-semibold tracking-normal">{hasSession ? "Start another session" : "Start a focus session"}</h2>
        {hasSession && <button type="button" className="text-sm text-mut hover:text-foreground" onClick={onReset}>Clear current</button>}
      </div>
      <label className="block">
        <span className="mb-1.5 block text-sm text-ink2">What are you working on?</span>
        <input id="task" className="input" required maxLength={200} value={task} onChange={(e) => setTask(e.target.value)} placeholder="e.g. History essay" />
      </label>
      <div>
        <span className="mb-1.5 block text-sm text-ink2">For how long?</span>
        <div className="seg" role="group" aria-label="Duration">
          {PRESETS.map((p) => (
            <button type="button" key={p} aria-pressed={!custom && dur === p} onClick={() => { setDur(p); setCustom(""); }}>{p} min</button>
          ))}
          <input type="number" min={1} max={90} placeholder="Custom" value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="Custom minutes (1-90)" />
        </div>
      </div>
      {error && <p className="text-sm text-rose-300">{error}</p>}
      <button type="submit" className="btn-primary h-12 w-full text-base" disabled={!valid || busy || disabled}>{busy ? "Starting…" : "Start focusing"}</button>
      <p className="text-center text-xs text-mut">Free. No sign-up. Works without the extension.</p>
    </form>
  );
}

function Chip({ label, on, detail }: { label: string; on: boolean; detail: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-ink2">
      <span className={`h-2 w-2 rounded-full ${on ? "bg-mint" : "bg-white/25"}`} /><span className="text-foreground">{label}</span> <span className="text-mut">{detail}</span>
    </span>
  );
}

function Dashboard({ live, local, now, onStop }: { live: Live | null; local: Local | null; now: number; onStop: () => void }) {
  const s = live ? { task: live.session.task, duration: live.session.duration, status: live.session.status, startedAt: Date.parse(live.session.startedAt), endsAt: Date.parse(live.session.endsAt) }
    : { ...local! };
  const remaining = s.endsAt - now;
  const events = live?.events ?? [];
  const drift = events.filter((e) => e.type === "browser_distraction" || e.type === "phone_detected").length;
  const focusMs = s.status === "active" ? Math.min(now, s.endsAt) - s.startedAt : Math.min(s.duration * 60_000, Math.max(0, (s.status === "stopped" ? s.endsAt : s.startedAt + s.duration * 60_000) - s.startedAt));
  const c = live?.conns;
  const statusLabel = { active: "Focusing", break: "On a break", completed: "Complete", stopped: "Stopped" }[s.status];
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="card lg:col-span-2">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-white/[.08] pb-4">
          <Chip label="Browser" on={!!c?.extensionConnected} detail={c?.extensionConnected ? "connected" : c?.extensionPaired ? "paired, not responding" : "not connected"} />
          <Chip label="Vision" on={!!c?.visionEnabled} detail={c?.visionEnabled ? "camera on (local)" : "off"} />
          <Chip label="Phone" on={!!c?.phoneVerified} detail={c?.phoneVerified ? c.phoneChannel === "whatsapp" ? "WhatsApp" : "Messages" : "not connected"} />
        </div>
        <div className={`mt-6 text-sm font-medium ${s.status === "active" ? "text-mint" : s.status === "break" ? "text-sky-300" : "text-mut"}`}>{statusLabel}</div>
        <div className="mt-1 text-xl font-semibold">{s.task}</div>
        <div className={`my-4 text-7xl font-semibold tracking-tight tabular-nums sm:text-8xl ${s.status === "break" ? "text-sky-300" : "text-foreground"}`}>
          {s.status === "active" || s.status === "break" ? fmt(remaining) : "00:00"}
        </div>
        <dl className="flex flex-wrap gap-10 text-sm text-mut">
          <div><dd className="text-2xl font-semibold text-foreground">{Math.floor(Math.max(0, focusMs) / 60000)} min</dd><dt>focused</dt></div>
          <div><dd className="text-2xl font-semibold text-foreground">{drift}</dd><dt>drifts caught</dt></div>
          <div><dd className="text-2xl font-semibold text-foreground">{s.duration} min</dd><dt>block length</dt></div>
        </dl>
        {(s.status === "active" || s.status === "break") && <button className="btn-ghost mt-6" onClick={onStop}>Stop session</button>}
        {s.status === "break" && <p className="mt-3 text-sky-200">Focus block complete. Take five minutes for water, a stretch or a walk.</p>}
      </div>
      <div className="card">
        <h3 className="mb-3 flex items-center justify-between">Activity <span className="label-live">Live</span></h3>
        {!live ? <p className="text-sm text-mut">Activity is unavailable in local mode.</p> : events.length === 0 ? <p className="text-sm text-mut">Nothing yet.</p> : (
          <ul className="max-h-80 space-y-2 overflow-y-auto text-sm">
            {events.map((e) => <li key={e.eventId}><span className="mr-2 text-mut tabular-nums">{new Date(e.receivedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>{describe(e)}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
}

function Connect({ live, status, onChange }: { live: Live; status: Status | null; onChange: () => void }) {
  return (
    <>
      <h2 className="mt-12 mb-4 font-sans text-base font-semibold tracking-normal text-ink2">Connect your devices</h2>
      <div className="grid gap-4 lg:grid-cols-3">
        <PairCard live={live} onChange={onChange} />
        <WebControl live={live} onChange={onChange} status={status} />
        <PhoneCard key={live.stored.sessionId} live={live} status={status} onChange={onChange} />
      </div>
    </>
  );
}

function PairCard({ live, onChange }: { live: Live; onChange: () => void }) {
  const [code, setCode] = useState(live.stored.pairingCode || "");
  const [exp, setExp] = useState(live.stored.pairingExpiresAt || "");
  const [copied, setCopied] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  const left = exp ? Date.parse(exp) - Date.now() : 0;
  const regen = async () => {
    const r = await api<{ pairingCode: string; pairingExpiresAt: string }>("/api/pair/code", { method: "POST", token: live.stored.token });
    setCode(r.pairingCode); setExp(r.pairingExpiresAt);
    store.set({ ...live.stored, pairingCode: r.pairingCode, pairingExpiresAt: r.pairingExpiresAt });
  };
  const disconnect = async () => { await api("/api/disconnect", { method: "POST", token: live.stored.token, body: {} }); onChange(); };
  const c = live.conns;
  return (
    <div className="card space-y-3">
      <h3>Connect Chrome</h3>
      {c?.extensionPaired ? (
        <>
          <p className="text-sm text-mint">{c.extensionConnected ? "Extension connected." : "Extension paired but not responding. Keep its control page open."}</p>
          <button className="btn-ghost w-full" onClick={disconnect}>Disconnect extension</button>
        </>
      ) : (
        <>
          <p className="text-sm text-ink2">Not connected. Pairing code (single use):</p>
          {code && left > 0 ? (
            <div className="well p-3 text-center font-mono text-sm tracking-wider break-all">{code}</div>
          ) : <p className="text-sm text-mut">Code expired.</p>}
          <div className="flex gap-2">
            <button className="btn-ghost flex-1" disabled={!code || left <= 0} onClick={() => { navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Copied" : "Copy"}</button>
            <button className="btn-ghost flex-1" onClick={regen}>New code</button>
          </div>
          {left > 0 && <p className="text-xs text-mut">Expires in {fmt(left)}</p>}
        </>
      )}
      <a className="btn-primary w-full" href="/downloads/bodi-extension.zip" download>Download extension (.zip)</a>
      <ol className="list-decimal space-y-0.5 pl-5 text-xs text-mut">
        <li>Unzip the download.</li>
        <li>Open chrome://extensions and turn on Developer mode.</li>
        <li>Click Load unpacked and pick the unzipped folder.</li>
        <li>Open the Bodi extension and paste the code above.</li>
      </ol>
      <p className="text-xs text-mut">Desktop Chrome only. Mobile browsers can&apos;t monitor other apps.</p>
    </div>
  );
}

function WebControl({ live, onChange, status }: { live: Live; onChange: () => void; status: Status | null }) {
  const [text, setText] = useState("");
  const [proposal, setProposal] = useState<{ type: string; payload: any } | null>(null);
  const [meta, setMeta] = useState<PlanResponse | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const paired = !!live.conns?.extensionPaired;
  const planIt = async () => {
    setBusy(true); setNote(null); setProposal(null);
    try {
      const r = await api<PlanResponse>("/api/plan", { method: "POST", token: live.stored.token, body: { text } });
      setMeta(r);
      if (r.ok) setProposal(r.command!); else setNote(r.clarification!);
    } catch (e) { setNote((e as Error).message); }
    setBusy(false);
  };
  // Agent mode: send the request as-is; the extension's agent works out the steps and reports back in the feed.
  const doIt = async () => {
    setBusy(true); setNote(null); setProposal(null); setMeta(null);
    try { await api("/api/commands", { method: "POST", token: live.stored.token, body: { type: "agent_task", payload: { text } } }); setNote("Sent to Bodi on your laptop. It picks it up within about 30 seconds and the result appears in your activity feed."); setText(""); onChange(); }
    catch (e) { setNote((e as Error).message); }
    setBusy(false);
  };
  const queue = async () => {
    if (!proposal) return;
    setBusy(true);
    try { await api("/api/commands", { method: "POST", token: live.stored.token, body: proposal }); setNote("Queued. Confirm on your laptop."); setProposal(null); setText(""); onChange(); }
    catch (e) { setNote((e as Error).message); }
    setBusy(false);
  };
  return (
    <div className="card space-y-3">
      <h3 className="flex items-center justify-between">Control your browser <span className="label-live">Live</span></h3>
      <p className="text-sm text-ink2">Ask for anything in Chrome: open sites, start a Google Doc, group or close tabs, block sites, set timers. <strong className="font-semibold text-foreground">Do it</strong> runs it on your paired laptop. <strong className="font-semibold text-foreground">Plan</strong> previews a single focus workspace.</p>
      {status && <p className="text-xs text-mut">Planner: {plannerNames[status.webPlanner ?? status.aiPlanner]}</p>}
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) planIt(); }}>
        <input className="input" maxLength={300} value={text} onChange={(e) => setText(e.target.value)} placeholder="Close YouTube, open a new doc and block reddit for 45 min" />
        <div className="flex gap-2">
          <button type="button" className="btn-primary flex-1" disabled={busy || !text.trim() || !paired} onClick={doIt} title={paired ? "" : "Pair the extension first"}>Do it</button>
          <button className="btn-ghost flex-1" disabled={busy || !text.trim()}>Plan</button>
        </div>
        {!paired && <p className="text-xs text-mut">Pair the extension to use Do it.</p>}
      </form>
      {proposal && (
        <div className="rounded-lg border border-accent/30 bg-accent/[.06] p-3 text-sm">
          <div className="font-semibold">{proposal.type.replace(/_/g, " ")}</div>
          {proposal.payload.task && <div>{proposal.payload.task} · {proposal.payload.duration} min</div>}
          {proposal.payload.urls && <div className="text-mut">Tabs: {proposal.payload.urls.join(", ")}</div>}
          {proposal.payload.outline && <ol className="list-decimal pl-5">{proposal.payload.outline.map((o: string) => <li key={o}>{o}</li>)}</ol>}
          <button className="btn-primary mt-2 w-full" disabled={!paired || busy} onClick={queue}>{paired ? "Send to my laptop" : "Pair the extension to send"}</button>
        </div>
      )}
      {note && <p className="text-sm text-ink2">{note}</p>}
      {meta && <PlannerBadge r={meta} />}
    </div>
  );
}

function PhoneCard({ live, status, onChange }: { live: Live; status: Status | null; onChange: () => void }) {
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [invite, setInvite] = useState<{ url: string; expiresAt: string } | null>(null);
  const [expired, setExpired] = useState(false);
  const [loadingInvite, setLoadingInvite] = useState(false);
  const requested = useRef(false);
  const token = live.stored.token;
  const verified = !!live.conns?.phoneVerified;
  const qrAvailable = !!(status?.messagingChannels?.messages || status?.messagingChannels?.whatsapp);
  const createInvite = useCallback(async () => {
    setNote(null);
    setLoadingInvite(true);
    try {
      const { code, expiresAt } = await api<{ code: string; expiresAt: string }>("/api/phone/invite", { method: "POST", token });
      const url = new URL("/connect", window.location.origin);
      url.hash = code;
      setExpired(false);
      setInvite({ url: url.href, expiresAt });
    } catch (error) {
      setNote((error as Error).message);
    } finally {
      setLoadingInvite(false);
    }
  }, [token]);
  useEffect(() => {
    if (!qrAvailable || live.conns === null || verified || requested.current) return;
    requested.current = true;
    void createInvite();
  }, [qrAvailable, live.conns, verified, createInvite]);
  useEffect(() => {
    if (!invite) return;
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, Date.parse(invite.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [invite]);
  const call = async (body: Record<string, unknown>) => {
    setNote(null);
    try { await api("/api/phone", { method: "POST", token: live.stored.token, body }); return true; } catch (e) { setNote((e as Error).message); return false; }
  };
  const c = live.conns;
  return (
    <div className="card space-y-3">
      <h3 className="text-lg">Message Bodi</h3>
      {c?.phoneVerified ? (
        <>
          <p className="text-sm text-mint">{c.phoneChannel === "whatsapp" ? "WhatsApp connected." : "Messages connected."} Text Bodi to plan what you want to work on.</p>
          <button className="btn-ghost w-full" onClick={async () => {
            if (await call({ action: "disable" })) {
              setInvite(null);
              requested.current = false;
              onChange();
            }
          }}>Disconnect phone</button>
        </>
      ) : qrAvailable && !manual ? (
        <>
          {invite && !expired ? (
            <>
              <p className="text-sm text-ink2">Scan with your phone camera and send the connect message to link this session.</p>
              <a href={invite.url} aria-label="Open the Bodi phone setup on this device" className="mx-auto block w-fit rounded-xl bg-white p-1 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">
                <QRCodeCanvas value={invite.url} size={168} level="M" marginSize={4} title="Connect your phone to Bodi" />
              </a>
              <a className="btn-ghost w-full" href={invite.url}>Open on this device</a>
            </>
          ) : (
            <button className="btn-ghost w-full" disabled={loadingInvite || live.conns === null} onClick={() => void createInvite()}>
              {loadingInvite ? "Getting your QR code…" : expired ? "Refresh QR code" : "Get QR code"}
            </button>
          )}
          {status?.liveMessaging && <button className="text-xs text-ink2 underline" onClick={() => setManual(true)}>Use phone number instead</button>}
        </>
      ) : !status?.liveMessaging ? (
        <>
          <p className="text-sm text-ink2">Live texting isn&apos;t switched on for this public site yet, so reminders appear in your activity feed marked <em>simulated</em> instead of being texted.</p>
          <a className="btn-ghost w-full" href="#demo">Try the simulated text chat</a>
        </>
      ) : !sent ? (
        <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await call({ action: "start", phone, consent })) setSent(true); }}>
          <input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+44 7700 900123" />
          <label className="flex items-start gap-2 text-xs text-ink2">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
            I agree to receive focus and break reminder texts from Bodi for this session. Reply STOP to opt out.
          </label>
          <button className="btn-primary w-full" disabled={!consent || !phone}>Send verification code</button>
        </form>
      ) : (
        <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await call({ action: "verify", code })) onChange(); }}>
          <input className="input" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} placeholder="6-digit code" />
          <button className="btn-primary w-full">Verify</button>
        </form>
      )}
      {manual && qrAvailable && !verified && <button className="text-xs text-ink2 underline" onClick={() => setManual(false)}>Use QR code</button>}
      {note && <p role="status" className="text-sm text-rose-300">{note}</p>}
    </div>
  );
}
