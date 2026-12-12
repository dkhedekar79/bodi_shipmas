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
      <div className="flex flex-wrap items-center gap-2 font-mono text-xs" data-nebius-badge="true">
        <span className="label-live">Live · Nebius Token Factory</span>
        <span className="rounded-full bg-white/10 px-2.5 py-0.5">{t.model}</span>
        <span className="rounded-full bg-white/10 px-2.5 py-0.5">{t.latencyMs} ms</span>
        <span className="rounded-full bg-white/10 px-2.5 py-0.5">
          {t.totalTokens !== null ? `${t.totalTokens} tokens (from API usage)` : "token usage not reported by API"}
        </span>
        {t.tokensPerSec !== null && <span className="rounded-full bg-white/10 px-2.5 py-0.5">{t.tokensPerSec} tok/s</span>}
      </div>
    );
  }
  const why = r.fallbackReason === "not_configured"
    ? "Nebius isn't configured on this server"
    : `the Nebius call failed (${r.fallbackDetail || r.fallbackReason})`;
  return (
    <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
      <span className="label-sim">Simulated · rule-based planner</span>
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
      <div className="font-mono text-accent">{c.type}</div>
      {p.task && <div className="text-lg">{p.task}{p.duration ? ` · ${p.duration} min` : ""}</div>}
      {!p.task && p.duration && <div className="text-lg">{p.duration} min</div>}
      {Array.isArray(p.urls) && p.urls.length > 0 && <div className="text-mut">Opens: {p.urls.join(", ")}</div>}
      {Array.isArray(p.outline) && p.outline.length > 0 && <ol className="list-decimal pl-5">{p.outline.map((o: string) => <li key={o}>{o}</li>)}</ol>}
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
    <section id="open-model" className="mx-auto max-w-6xl px-5 py-12">
      <p className="eyebrow mb-2">Powered by open models on Nebius</p>
      <h2 className="text-3xl sm:text-4xl">One sentence in, a focus plan out.</h2>
      <p className="mt-2 max-w-2xl text-ink2">This is the brain behind &quot;text Bodi to start&quot;. An open model on Nebius Token Factory turns what you type into a safe, validated plan: task, timer, allowlisted tabs and an outline. Edit the example and run it. Nothing gets opened or sent; this only plans.</p>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) run(); }}>
          <label className="block text-sm text-ink2" htmlFor="nebius-input">What would you text Bodi?</label>
          <textarea id="nebius-input" className="input min-h-24" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((ex) => <button type="button" key={ex} className="rounded-full bg-white/5 px-3 py-1 text-xs text-ink2 ring-1 ring-white/10 hover:bg-white/10" onClick={() => setText(ex)}>{ex}</button>)}
          </div>
          <button className="btn-primary w-full" disabled={busy || !text.trim()}>{busy ? "Planning…" : "Plan it"}</button>
        </form>
        <div className="card space-y-3" aria-live="polite">
          <h3 className="text-xl">Result</h3>
          {!res && !err && <p className="text-sm text-mut">Run the example to see the plan, the model that produced it and how long it took.</p>}
          {err && <p className="text-sm text-rose-300">{err}</p>}
          {res && <><PlanView r={res} /><PlannerBadge r={res} /></>}
        </div>
      </div>
    </section>
  );
}
