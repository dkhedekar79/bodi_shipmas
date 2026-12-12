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
    setEvents((e) => [{ id: Date.now() + Math.random(), type, data, at: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) }, ...e].slice(0, 30));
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
    <section id="demo" className="playground-panel">
      <div className="panel-heading"><h3>Distraction simulator</h3><p>Try a browser or phone distraction and see how Bodi reacts. Messages and events are simulated.</p></div>
      <div className="panel-grid grid gap-4 lg:grid-cols-3">
        <div className="card space-y-2">
          <h4 className="mb-3 font-semibold">Trigger an event</h4>
          <button className="btn-ghost w-full justify-start" onClick={() => { push("browser_distraction", { domain: "youtube.com" }); remind(`Back to your ${task.toLowerCase()}?`); }}>
            Open a distracting site
          </button>
          <button className="btn-ghost w-full justify-start" onClick={() => { push("phone_detected", { confidence: 0.86, duration: 5 }); remind("Your camera may have spotted a phone. Still on task?"); }}>
            Pick up your phone
          </button>
          <button className="btn-ghost w-full justify-start" onClick={() => { push("break_started", { duration: 5 }); remind("Focus block complete. Take five minutes for water, a stretch or a walk."); }}>
            Finish a focus block
          </button>
          <button className="btn-ghost w-full justify-start" onClick={() => push("user_refocused", {})}>Get back on task</button>
          {workspace && (
            <div className="mt-3 rounded-lg border border-accent/30 bg-accent/[.06] p-3 text-sm">
              <div className="mb-1 font-semibold">Proposed workspace</div>
              <div>{workspace.task} · {workspace.duration} min</div>
              <div className="text-mut">Tabs: {workspace.urls.join(", ")}</div>
              <ol className="mt-1 list-decimal pl-5 text-ink2">{workspace.outline.map((o) => <li key={o}>{o}</li>)}</ol>
              <div className="mt-2 text-xs text-mut">Waits for you to confirm on your laptop.</div>
            </div>
          )}
        </div>
        <div className="card flex flex-col">
          <h4 className="mb-3 font-semibold">Text Bodi</h4>
          <div className="well mb-3 flex-1 space-y-2 overflow-y-auto p-3 text-sm" style={{ maxHeight: 280, minHeight: 200 }}>
            {chat.map((c, i) => (
              <div key={i} className={c.from === "you" ? "text-right" : ""}>
                <span className={`inline-block max-w-[85%] rounded-2xl px-3 py-1.5 text-left ${c.from === "you" ? "bg-accent text-white" : "bg-[#e3f1f2] text-foreground"}`}>{c.text}</span>
              </div>
            ))}
          </div>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <input aria-label="Message to Bodi" className="input min-w-0 flex-1" value={msg} maxLength={300} onChange={(e) => setMsg(e.target.value)} placeholder="Start my history essay for 25 minutes" />
            <button className="btn-primary shrink-0">Send</button>
          </form>
        </div>
        <div className="card">
          <h4 className="mb-3 font-semibold">Activity</h4>
          {events.length === 0 ? <p className="text-sm text-mut">Nothing yet. Try a button or send a text.</p> : (
            <ul className="space-y-2 text-sm">
              {events.map((e) => <li key={e.id}><span className="mr-2 text-mut tabular-nums">{e.at}</span>{describe(e)}</li>)}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
