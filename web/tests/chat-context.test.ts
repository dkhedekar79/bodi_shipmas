import { describe, it, expect } from "vitest";
import { buildChatContext } from "@/lib/chat-context";
import type { EventRow, SessionRow } from "@/lib/db";

const now = Date.parse("2026-12-12T17:00:00Z");
const at = (m: number) => new Date(now - m * 60_000).toISOString();
const ev = (type: string, minsAgo: number, data = {}): EventRow => ({ id: type + minsAgo, session_id: "s", event_id: type + minsAgo, type, data, occurred_at: at(minsAgo), created_at: at(minsAgo) });

describe("chat context", () => {
  it("counts focus, breaks and distractions, and keeps the conversation", () => {
    const session = { id: "s", task: "Essay", duration: 25, status: "active", started_at: at(10), ends_at: new Date(now + 15 * 60_000).toISOString() } as SessionRow;
    const events = [
      ev("session_started", 60), ev("phone_detected", 50), ev("break_started", 35),
      ev("sms_received", 34, { said: "hi", reply: "hey!" }),
      ev("session_started", 10), ev("attention_drift", 5), ev("phone_detected", 2),
    ].reverse();
    const c = buildChatContext(session, events, true, now);
    expect(c.minutesLeft).toBe(15);
    expect(c.minutesIn).toBe(10);
    expect(c.today).toEqual({ focusedMinutes: 25 + 10, blocks: 2, breaks: 1, distractions: 3 });
    expect(c.distractionsThisBlock).toEqual({ phone: 1, headDown: 1, tabs: 0 });
    expect(c.lastDistraction).toEqual({ kind: "phone", minutesAgo: 2 });
    expect(c.conversation).toEqual([{ from: "them", text: "hi" }, { from: "bodi", text: "hey!" }]);
  });
});
