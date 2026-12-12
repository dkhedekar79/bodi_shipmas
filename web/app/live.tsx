"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { api, ApiError, Conns, describe, event, fmt, PlanResponse, PubEvent, PubSession, Status, store, Stored } from "./lib-client";
import { PlannerBadge } from "./nebius-demo";

type Live = { stored: Stored; session: PubSession; events: PubEvent[]; conns: Conns | null };
type Local = { task: string; duration: number; startedAt: number; endsAt: number; status: PubSession["status"] };

const PRESETS = [25, 45, 90];

export default function LiveApp({ status }: { status: Status | null }) {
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
      <StartForm onStart={start} error={error} disabled={!restored} hasSession={!!(live || local)} onReset={reset} />
      {(live || local) && (
        <section id="dashboard" className="mx-auto max-w-6xl px-4 pb-8">
          {degraded && (
            <div className="mb-4 rounded-xl bg-amber-400/10 p-3 text-sm text-amber-200 ring-1 ring-amber-300/30">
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
    <section id="start" className="mx-auto max-w-6xl px-4 pb-10">
      <form className="card mx-auto max-w-2xl space-y-4" onSubmit={async (e) => { e.preventDefault(); if (!valid) return; setBusy(true); await onStart(task.trim(), duration); setBusy(false); }}>
        <div className="flex items-center justify-between">
          <h2 className="text-2xl">{hasSession ? "Start another session" : "Start a focus session"}</h2>
          {hasSession && <button type="button" className="text-sm text-white/60 underline" onClick={onReset}>Clear current</button>}
        </div>
        <label className="block">
          <span className="mb-1 block text-sm text-white/70">What are you working on?</span>
          <input className="input" required maxLength={200} value={task} onChange={(e) => setTask(e.target.value)} placeholder="History essay" />
        </label>
        <div>
          <span className="mb-1 block text-sm text-white/70">How long?</span>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button type="button" key={p} onClick={() => { setDur(p); setCustom(""); }}
                className={`btn ${!custom && dur === p ? "bg-accent text-[#0E2430]" : "border border-white/15"}`}>{p} min</button>
            ))}
            <input className="input w-32" type="number" min={1} max={90} placeholder="Custom" value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="Custom minutes (1-90)" />
          </div>
        </div>
        {error && <p className="text-sm text-rose-300">{error}</p>}
        <button className="btn-primary w-full text-lg" disabled={!valid || busy || disabled}>{busy ? "Starting…" : "Lock in now"}</button>
        <p className="text-center text-xs text-white/50">No sign-up, email or payment. Guest sessions expire after 24 hours.</p>
      </form>
    </section>
  );
}

function Chip({ label, on, detail }: { label: string; on: boolean; detail: string }) {
  return (
    <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm ring-1 ${on ? "bg-emerald-400/10 text-emerald-200 ring-emerald-300/30" : "bg-white/5 text-white/60 ring-white/15"}`}>
      <span className={`h-2 w-2 rounded-full ${on ? "bg-emerald-400" : "bg-white/30"}`} />{label}: {detail}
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
        <div className="flex flex-wrap items-center gap-2">
          <Chip label="Browser" on={!!c?.extensionConnected} detail={c?.extensionConnected ? "connected" : c?.extensionPaired ? "paired, not responding" : "not connected"} />
          <Chip label="Vision" on={!!c?.visionEnabled} detail={c?.visionEnabled ? "camera on (local)" : "off"} />
          <Chip label="Phone" on={!!c?.phoneVerified} detail={c?.phoneVerified ? c.phoneChannel === "whatsapp" ? "WhatsApp" : "Messages" : "not connected"} />
        </div>
        <div className="mt-6 text-sm uppercase tracking-wider text-white/50">{statusLabel}</div>
        <div className="text-lg font-semibold">{s.task}</div>
        <div className={`my-4 font-mono text-7xl font-bold tabular-nums sm:text-8xl ${s.status === "break" ? "text-sky-300" : "text-white"}`}>
          {s.status === "active" || s.status === "break" ? fmt(remaining) : "00:00"}
        </div>
        <div className="flex flex-wrap gap-6 text-sm text-white/70">
          <div><div className="text-2xl font-bold text-white">{Math.floor(Math.max(0, focusMs) / 60000)} min</div>focused</div>
          <div><div className="text-2xl font-bold text-white">{drift}</div>drifts caught</div>
          <div><div className="text-2xl font-bold text-white">{s.duration} min</div>block</div>
        </div>
        {(s.status === "active" || s.status === "break") && <button className="btn-ghost mt-6" onClick={onStop}>Stop session</button>}
        {s.status === "break" && <p className="mt-3 text-sky-200">Focus block complete. Take five minutes for water, a stretch or a walk.</p>}
      </div>
      <div className="card">
        <h3 className="mb-2 font-semibold">Activity <span className="label-live ml-1">Live</span></h3>
        {!live ? <p className="text-sm text-white/50">Activity is unavailable in local mode.</p> : events.length === 0 ? <p className="text-sm text-white/50">Nothing yet.</p> : (
          <ul className="max-h-80 space-y-1.5 overflow-y-auto text-sm">
            {events.map((e) => <li key={e.eventId}><span className="text-white/40">{new Date(e.receivedAt).toLocaleTimeString()}</span> {describe(e)}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
}

function Connect({ live, status, onChange }: { live: Live; status: Status | null; onChange: () => void }) {
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-3">
      <PairCard live={live} onChange={onChange} />
      <WebControl live={live} onChange={onChange} status={status} />
      <PhoneCard key={live.stored.sessionId} live={live} status={status} onChange={onChange} />
    </div>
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
      <h3 className="font-semibold">Connect browser</h3>
      {c?.extensionPaired ? (
        <>
          <p className="text-sm text-emerald-200">{c.extensionConnected ? "Extension connected." : "Extension paired but not responding. Keep its control page open."}</p>
          <button className="btn-ghost w-full" onClick={disconnect}>Disconnect extension</button>
        </>
      ) : (
        <>
          <p className="text-sm text-white/70">Not connected. Pairing code (single use):</p>
          {code && left > 0 ? (
            <div className="rounded-xl bg-black/40 p-3 text-center font-mono text-sm tracking-wider break-all">{code}</div>
          ) : <p className="text-sm text-white/50">Code expired.</p>}
          <div className="flex gap-2">
            <button className="btn-ghost flex-1" disabled={!code || left <= 0} onClick={() => { navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Copied" : "Copy"}</button>
            <button className="btn-ghost flex-1" onClick={regen}>New code</button>
          </div>
          {left > 0 && <p className="text-xs text-white/50">Expires in {fmt(left)}</p>}
        </>
      )}
      <a className="btn-primary w-full" href="/downloads/bodi-extension.zip" download>Download Chrome extension (ZIP)</a>
      <ol className="list-decimal space-y-0.5 pl-5 text-xs text-white/60">
        <li>Unzip the download.</li>
        <li>Open chrome://extensions and turn on Developer mode.</li>
        <li>Click Load unpacked and pick the unzipped folder.</li>
        <li>Open the Bodi extension and paste the code above.</li>
      </ol>
      <p className="text-xs text-white/50">Desktop Chrome only. Mobile browsers can&apos;t monitor other apps.</p>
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
  const queue = async () => {
    if (!proposal) return;
    setBusy(true);
    try { await api("/api/commands", { method: "POST", token: live.stored.token, body: proposal }); setNote("Queued. Confirm on your laptop."); setProposal(null); setText(""); onChange(); }
    catch (e) { setNote((e as Error).message); }
    setBusy(false);
  };
  return (
    <div className="card space-y-3">
      <h3 className="font-semibold">Web control <span className="label-live ml-1">Live</span></h3>
      <p className="text-xs text-white/60">Type a request and Bodi plans a workspace ({status?.aiPlanner === "nebius" ? "open model on Nebius" : "rule-based planner, Nebius not configured"}). It is queued for your paired extension. This is web control, not SMS.</p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) planIt(); }}>
        <input className="input" maxLength={300} value={text} onChange={(e) => setText(e.target.value)} placeholder="Start my history essay for 25 minutes" />
        <button className="btn-ghost" disabled={busy || !text.trim()}>Plan</button>
      </form>
      {proposal && (
        <div className="rounded-xl bg-accent/10 p-3 text-sm ring-1 ring-accent/30">
          <div className="font-semibold">{proposal.type.replace("_", " ")}</div>
          {proposal.payload.task && <div>{proposal.payload.task} · {proposal.payload.duration} min</div>}
          {proposal.payload.urls && <div className="text-white/60">Tabs: {proposal.payload.urls.join(", ")}</div>}
          {proposal.payload.outline && <ol className="list-decimal pl-5">{proposal.payload.outline.map((o: string) => <li key={o}>{o}</li>)}</ol>}
          <button className="btn-primary mt-2 w-full" disabled={!paired || busy} onClick={queue}>{paired ? "Send to my laptop" : "Pair the extension to send"}</button>
        </div>
      )}
      {note && <p className="text-sm text-white/80">{note}</p>}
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
          <p className="text-sm text-white/70">Live texting isn&apos;t switched on for this public site yet, so reminders appear in your activity feed marked <em>simulated</em> instead of being texted.</p>
          <a className="btn-ghost w-full" href="#demo">Try the simulated text chat</a>
        </>
      ) : !sent ? (
        <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await call({ action: "start", phone, consent })) setSent(true); }}>
          <input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+44 7700 900123" />
          <label className="flex items-start gap-2 text-xs text-white/70">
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
