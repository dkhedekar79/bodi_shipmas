"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { chromeOnline, controls, useNow, type Live } from "./app-client";
import { ApiError } from "./lib-client";
import { suggest } from "./suggestions";
import MessageText from "./lockin/message-text";

// ---------- chat ----------
interface Msg { id: string; from: "me" | "bodi" | "sys"; text: string; cmd?: string; at: number; }
const newMsg = (from: Msg["from"], text: string): Msg => ({ id: crypto.randomUUID(), from, text, at: Date.now() });
const SEND = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;

export default function Chat({ live, draft = "" }: { live: Live; draft?: string }) {
  const key = `bodi.chat.${live.session.id}`;
  // Mounted only in the browser (after the first data load), so storage is safe to read here.
  const [msgs, setMsgs] = useState<Msg[]>(() => { try { return JSON.parse(sessionStorage.getItem(key) || "[]"); } catch { return []; } });
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const now = useNow();
  const online = chromeOnline(live.connections);
  const task = live.session.status === "active" || live.session.status === "break" ? live.session.task : draft;
  // Bodi's replies (and failures) come from the live feed, matched to what we asked.
  const shown = useMemo(() => {
    const out: Msg[] = [];
    for (const m of msgs) {
      out.push(m);
      if (m.from !== "me" || !m.cmd || msgs.some((r) => r.from !== "me" && r.cmd === m.cmd)) continue;
      const reply = live.events.find((e) => e.type === "agent_reply" && e.data.commandId === m.cmd);
      const failed = live.events.find((e) => e.type === "command_acked" && e.data.id === m.cmd && e.data.status === "failed");
      if (reply) out.push({ id: reply.eventId, from: "bodi", text: String(reply.data.reply), cmd: m.cmd, at: Date.parse(reply.occurredAt) });
      else if (failed) out.push({ id: failed.eventId, from: "sys", text: "Bodi couldn’t finish that one. Try rephrasing it.", cmd: m.cmd, at: Date.parse(failed.occurredAt) });
      else if (now && now - m.at > 5 * 60_000) out.push({ id: `${m.cmd}-late`, from: "sys", text: "No answer from Chrome. Check it’s open and connected.", cmd: m.cmd, at: now });
    }
    return out;
  }, [msgs, live.events, now]);
  const waiting = shown.some((m) => m.from === "me" && m.cmd && !shown.some((r) => r.from !== "me" && r.cmd === m.cmd));
  useEffect(() => { if (shown.length) sessionStorage.setItem(key, JSON.stringify(shown.slice(-60))); }, [key, shown]);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [shown.length, waiting]);

  const send = async (raw: string) => {
    const t = raw.replace(/\s+/g, " ").trim().slice(0, 500);
    if (!t || sending) return;
    const mine = newMsg("me", t);
    setMsgs((m) => [...m, mine]); setText(""); setSending(true);
    try {
      const { id } = await controls.ask(task ? `${t} (I'm working on: ${task})` : t);
      setMsgs((m) => m.map((x) => x.id === mine.id ? { ...x, cmd: id } : x));
    } catch (e) {
      const msg = e instanceof ApiError && e.status === 409 ? "Connect Chrome first so Bodi can do this for you." : e instanceof ApiError && e.status === 429 ? "That’s a lot of requests. Give it a minute." : "That didn’t send. Try again.";
      setMsgs((m) => [...m, newMsg("sys", msg)]);
    } finally { setSending(false); }
  };
  const suggestions = draft ? suggest(draft, []).actions : task
    ? ["Open my notes for this", "Find a short video that explains this", "Close my distracting tabs", "Quiz me with one question"]
    : ["Open my notes", "Find a study playlist on YouTube", "What should I work on first?"];
  return (
    <section className="panel chat" aria-label="Chat with Bodi">
      <div className="chat-head">
        <Image src="/bodi/mood/mood-watch-256.webp" width={38} height={38} alt="" />
        <div><strong>Bodi</strong><span>{online ? "Can open sites and find things for you" : "Offline: connect Chrome to chat"}</span></div>
      </div>
      <div className="chat-log" ref={logRef} aria-live="polite">
        {!shown.length && <p className="msg bodi">{online ? draft ? `I can help with “${draft}”. Want me to find something first, or start your orbit with the timer you picked?` : "What do you need? Try “Open my biology notes” or “Find a video on enzymes”." : "Connect the extension to ask me questions, open your work and set up your tabs."}</p>}
        {shown.map((m) => <p key={m.id} className={`msg ${m.from}`}>{m.from === "bodi" ? <MessageText text={m.text} /> : m.text}</p>)}
        {(waiting || sending) && <span className="typing" aria-label="Bodi is working"><i /><i /><i /></span>}
      </div>
      {online && (!shown.length || draft) && <div className="chat-suggest">
        {draft && <button type="submit" form="start-orbit">Start orbit</button>}
        {!shown.length && suggestions.map((s) => <button key={s} type="button" onClick={() => void send(s)}>{s}</button>)}
      </div>}
      {!online && <p className="chat-off"><Link className="link" href="/onboarding?step=chrome">Connect Chrome</Link></p>}
      <form className="chat-form" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <label className="sr-only" htmlFor="chat-input">Message Bodi</label>
        <input id="chat-input" value={text} onChange={(e) => setText(e.target.value)} placeholder={online ? "Ask Bodi or tell it what to open" : "Connect Chrome to chat"} disabled={!online} maxLength={500} autoComplete="off" />
        <button aria-label="Send" disabled={!online || sending || !text.trim()}>{SEND}</button>
      </form>
    </section>
  );
}
