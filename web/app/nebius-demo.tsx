"use client";
import { useState } from "react";
import { api, PlanResponse } from "./lib-client";

const EXAMPLES = [
  "Help me start my history essay. Give me 25 minutes.",
  "I need to revise biology for my exam, 45 mins please",
  "ugh I'm wiped, can I take a 10 minute break?",
];

/** Shows exactly what ran: live model name + latency + API-reported tokens, or a clear simulated label. */
export function PlannerBadge({ r }: { r: PlanResponse }) {
  if (!r.simulated && r.telemetry) {
    const t = r.telemetry;
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-white/[.08] pt-3 text-xs" data-nebius-badge="true">
        <span className="label-live">Nebius Token Factory</span>
        <span className="text-mut">·</span><span className="text-ink2">{t.model}</span>
        <span className="text-mut">·</span><span className="text-ink2">{t.latencyMs} ms</span>
        <span className="text-mut">·</span><span className="text-ink2">
          {t.totalTokens !== null ? `${t.totalTokens} tokens (from API usage)` : "token usage not reported by API"}
        </span>
        {t.tokensPerSec !== null && <><span className="text-mut">·</span><span className="text-ink2">{t.tokensPerSec} tok/s</span></>}
      </div>
    );
  }
  const why = r.fallbackReason === "not_configured"
    ? "Nebius isn't configured on this server"
    : `the Nebius call failed (${r.fallbackDetail || r.fallbackReason})`;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-white/[.08] pt-3 text-xs">
      <span className="label-sim">Rule-based planner</span>
      <span className="text-mut">This plan came from rules because {why}.{!r.telemetry && " No model ran and no tokens were used."}</span>
      {r.telemetry && <span className="text-mut">The model attempt ({r.telemetry.model}, {r.telemetry.latencyMs} ms{r.telemetry.totalTokens !== null ? `, ${r.telemetry.totalTokens} tokens per API usage` : ""}) was rejected.</span>}
    </div>
  );
}

export function PlanView({ r }: { r: PlanResponse }) {
  if (!r.ok) return <p className="text-sm">Bodi asks: <em>{r.clarification}</em></p>;
  const c = r.command!;
  const p = c.payload;
  return (
    <div className="space-y-1 text-sm">
      <div className="text-xs font-medium text-accent">{c.type.replace(/_/g, " ")}</div>
      {p.task && <div className="text-lg font-semibold">{p.task}{p.duration ? ` · ${p.duration} min` : ""}</div>}
      {!p.task && p.duration && <div className="text-lg font-semibold">{p.duration} min</div>}
      {Array.isArray(p.urls) && p.urls.length > 0 && <div className="text-mut">Opens: {p.urls.join(", ")}</div>}
      {Array.isArray(p.outline) && p.outline.length > 0 && <ol className="list-decimal pl-5 text-ink2">{p.outline.map((o: string) => <li key={o}>{o}</li>)}</ol>}
    </div>
  );
}

export default function NebiusDemo() {
  const [text, setText] = useState(EXAMPLES[0]);
  const [res, setRes] = useState<PlanResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true); setErr(null);
    try { setRes(await api<PlanResponse>("/api/demo/plan", { method: "POST", body: { text } })); }
    catch (e) { setErr((e as Error).message); setRes(null); }
    setBusy(false);
  };
  return (
    <section id="open-model" className="section">
      <h2 className="text-3xl sm:text-4xl">One sentence in, a focus plan out</h2>
      <p className="lede">This is what runs when you text Bodi. An open model on Nebius Token Factory turns a message into a checked plan: task, timer, allowed tabs and an outline. Nothing is opened or sent here.</p>
      <div className="mt-8 grid gap-4 lg:grid-cols-2">
        <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) run(); }}>
          <label className="block text-sm text-ink2" htmlFor="nebius-input">What would you text Bodi?</label>
          <textarea id="nebius-input" className="input min-h-24 resize-none" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((ex) => <button type="button" key={ex} className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${text === ex ? "border-white/30 text-foreground" : "border-white/10 text-mut hover:text-foreground"}`} onClick={() => setText(ex)}>{ex}</button>)}
          </div>
          <button className="btn-primary w-full" disabled={busy || !text.trim()}>{busy ? "Planning…" : "Plan it"}</button>
        </form>
        <div className="card space-y-3" aria-live="polite">
          <h3 className="text-sm font-medium text-ink2">Result</h3>
          {!res && !err && <p className="text-sm text-mut">Press “Plan it” to see the plan, which model made it and how long it took.</p>}
          {err && <p className="text-sm text-rose-300">{err}</p>}
          {res && <><PlanView r={res} /><PlannerBadge r={res} /></>}
        </div>
      </div>
    </section>
  );
}
