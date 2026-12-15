// Live facts for Bodi's texts: time left, distractions this block, today's focus, and the recent conversation.
// Pure (no I/O) so it's easy to test; built from the session row and its event feed (newest first).
import type { EventRow, SessionRow } from "./db";
import type { ChatContext } from "./chat-triage";

const DISTRACTION: Record<string, "phone" | "headDown" | "tabs"> = { phone_detected: "phone", attention_drift: "headDown", browser_distraction: "tabs" };
const ENDS_FOCUS = new Set(["break_started", "session_stopped", "session_completed"]);

export function buildChatContext(session: SessionRow, eventsNewestFirst: EventRow[], laptopPaired: boolean, nowMs = Date.now(), connectionId?: string): ChatContext {
  const live = session.status === "active" || session.status === "break";
  const endsAt = Date.parse(session.ends_at);
  const minutesLeft = live && Number.isFinite(endsAt) ? Math.max(0, Math.ceil((endsAt - nowMs) / 60_000)) : null;
  const minutesIn = session.status === "active" ? Math.max(0, Math.floor((nowMs - Date.parse(session.started_at)) / 60_000)) : null;

  const dayAgo = nowMs - 24 * 3600_000;
  const events = [...eventsNewestFirst].reverse().filter((e) => Date.parse(e.occurred_at) >= dayAgo);
  const today = { focusedMinutes: 0, blocks: 0, breaks: 0, distractions: 0 };
  const block = { phone: 0, headDown: 0, tabs: 0 };
  let focusStart: number | null = null;
  let last: { kind: string; at: number } | null = null;
  const blockStart = Date.parse(session.started_at);
  for (const e of events) {
    const at = Date.parse(e.occurred_at);
    if (e.type === "session_started") {
      if (focusStart != null) today.focusedMinutes += (at - focusStart) / 60_000;
      focusStart = at; today.blocks++;
    } else if (ENDS_FOCUS.has(e.type)) {
      if (focusStart != null) today.focusedMinutes += (at - focusStart) / 60_000;
      focusStart = null;
      if (e.type === "break_started") today.breaks++;
    }
    const kind = DISTRACTION[e.type];
    if (kind) {
      today.distractions++;
      last = { kind: kind === "headDown" ? "head down" : kind === "tabs" ? "distracting tab" : "phone", at };
      if (session.status === "active" && at >= blockStart) block[kind]++;
    }
  }
  if (focusStart != null && session.status === "active") today.focusedMinutes += (Math.min(nowMs, endsAt) - focusStart) / 60_000;
  today.focusedMinutes = Math.max(0, Math.round(today.focusedMinutes));

  // The conversation so far: their texts and Bodi's replies, oldest first, last few only.
  const conversation: { from: "them" | "bodi"; text: string }[] = [];
  for (const e of events) {
    if (connectionId && e.data?.connectionId !== connectionId) continue;
    if (e.type === "sms_received") {
      if (typeof e.data?.said === "string") conversation.push({ from: "them", text: e.data.said });
      if (typeof e.data?.reply === "string") conversation.push({ from: "bodi", text: e.data.reply });
    } else if (e.type === "reminder" && e.data?.kind === "command_result" && e.data.delivery === "sent") {
      conversation.push({ from: "bodi", text: String(e.data.text).slice(0, 200) });
    } else if (e.type === "agent_reply" && typeof e.data?.reply === "string") conversation.push({ from: "bodi", text: String(e.data.reply).slice(0, 900) }); // links stay whole for "open them"
  }

  return {
    task: live ? session.task : null,
    status: session.status,
    minutesLeft, minutesIn,
    blockMinutes: live ? session.duration : null,
    distractionsThisBlock: block,
    lastDistraction: last ? { kind: last.kind, minutesAgo: Math.max(0, Math.round((nowMs - last.at) / 60_000)) } : null,
    today,
    laptopPaired,
    conversation: conversation.slice(-8),
    recentMessages: conversation.filter((c) => c.from === "bodi").slice(-4).map((c) => c.text),
  };
}

/** Recent answers sent with an extension chat turn. Only the current goal can request actions. */
export function parseExtensionConversation(value: unknown): NonNullable<ChatContext["conversation"]> {
  if (!Array.isArray(value)) return [];
  return value.slice(-8).flatMap(entry => {
    if (!entry || (entry.from !== "them" && entry.from !== "bodi") || typeof entry.text !== "string") return [];
    const text = entry.text.trim().slice(0, 900);
    return text ? [{ from: entry.from, text }] : [];
  });
}
