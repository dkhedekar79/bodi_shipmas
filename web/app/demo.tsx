"use client";
import { useState } from "react";
import { rulePlan } from "@/lib/planner";
import { describe } from "./lib-client";

// Simulated demo: local state only. Never calls the API, never sends texts, never opens tabs.
interface DemoEvent { id: number; type: string; data: Record<string, unknown>; at: string; }
interface Chat { from: "you" | "lockin"; text: string; }

export default function Demo() {
  const [events, setEvents] = useState<DemoEvent[]>([]);
  const [chat, setChat] = useState<Chat[]>([{ from: "lockin", text: "Hi! Text me what you're working on, e.g. \"Help me start my history essay. Give me 25 minutes.\"" }]);
  const [msg, setMsg] = useState("");
  const [workspace, setWorkspace] = useState<{ task: string; duration: number; urls: string[]; outline: string[] } | null>(null);
  const task = workspace?.task || "History essay";

  const push = (type: string, data: Record<string, unknown>) =>
    setEvents((e) => [{ id: Date.now() + Math.random(), type, data, at: new Date().toLocaleTimeString() }, ...e].slice(0, 30));
  const remind = (text: string) => {
    push("reminder", { text, delivery: "simulated" });
    setChat((c) => [...c, { from: "lockin", text }]);
  };

  const send = () => {
    const text = msg.trim(); if (!text) return;
    setMsg("");
    const r = rulePlan(text, task);
    const next: Chat[] = [{ from: "you", text }];
    if (!r.ok) next.push({ from: "lockin", text: r.clarification });
    else {
      const p = r.command.payload as any;
      if (r.command.type === "setup_workspace") {
        setWorkspace({ task: p.task, duration: p.duration, urls: p.urls, outline: p.outline });
        push("command_queued", { type: "setup_workspace", source: "sms" });
        next.push({ from: "lockin", text: "I've queued your workspace. Confirm on your laptop." });
      } else if (r.command.type === "start_break") {
        push("break_started", { duration: p.duration });
        next.push({ from: "lockin", text: `Break queued for ${p.duration} minutes.` });
      } else {
        push("session_stopped", {});
        next.push({ from: "lockin", text: "Stopped. Nice work today." });
      }
    }
    setChat((c) => [...c, ...next]);
  };

  return (
    <section id="demo" className="mx-auto max-w-6xl px-4 py-16">
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h2 className="text-3xl">Try it without installing anything</h2>
        <span className="label-sim">Simulated demo</span>
      </div>
      <p className="mb-6 max-w-2xl text-white/70">
        Everything in this box runs in your browser only. No texts are sent, no tabs are opened, and nothing is saved. It shows how the
        Chrome extension and text messaging behave once connected.
      </p>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card space-y-3">
          <h3 className="font-semibold">Simulate a distraction</h3>
          <button className="btn-ghost w-full" onClick={() => { push("browser_distraction", { domain: "youtube.com" }); remind(`Back to your ${task.toLowerCase()}?`); }}>
            Open a distracting website
          </button>
          <button className="btn-ghost w-full" onClick={() => { push("phone_detected", { confidence: 0.86, duration: 5 }); remind("Your camera may have spotted a phone. Still on task?"); }}>
            Possible phone detected
          </button>
          <button className="btn-ghost w-full" onClick={() => { push("break_started", { duration: 5 }); remind("Focus block complete. Take five minutes for water, a stretch or a walk."); }}>
            Trigger a break reminder
          </button>
          <button className="btn-ghost w-full" onClick={() => push("user_refocused", {})}>Back on task</button>
          {workspace && (
            <div className="rounded-xl bg-accent/10 p-3 text-sm ring-1 ring-accent/30">
              <div className="mb-1 font-semibold">Proposed workspace (needs confirmation on laptop)</div>
              <div>{workspace.task} · {workspace.duration} min</div>
              <div className="text-white/60">Tabs: {workspace.urls.join(", ")}</div>
              <ol className="mt-1 list-decimal pl-5">{workspace.outline.map((o) => <li key={o}>{o}</li>)}</ol>
            </div>
          )}
        </div>
        <div className="card flex flex-col">
          <h3 className="mb-2 font-semibold">Text Bodi <span className="label-sim ml-1">Simulated chat</span></h3>
          <div className="mb-3 flex-1 space-y-2 overflow-y-auto rounded-xl bg-black/30 p-3 text-sm" style={{ maxHeight: 280, minHeight: 200 }}>
            {chat.map((c, i) => (
              <div key={i} className={c.from === "you" ? "text-right" : ""}>
                <span className={`inline-block max-w-[85%] rounded-2xl px-3 py-1.5 ${c.from === "you" ? "bg-accent text-[#0E2430]" : "bg-white/10"}`}>{c.text}</span>
              </div>
            ))}
          </div>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <input className="input" value={msg} maxLength={300} onChange={(e) => setMsg(e.target.value)} placeholder="Start my history essay for 25 minutes" />
            <button className="btn-primary">Send</button>
          </form>
        </div>
        <div className="card">
          <h3 className="mb-2 font-semibold">Demo activity</h3>
          {events.length === 0 ? <p className="text-sm text-white/50">Press a button to see what Bodi records.</p> : (
            <ul className="space-y-1.5 text-sm">
              {events.map((e) => <li key={e.id}><span className="text-white/40">{e.at}</span> {describe(e)}</li>)}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
