import { describe, it, expect } from "vitest";
import { ruleTriage } from "@/lib/chat-triage";

describe("text triage without an AI provider", () => {
  it.each(["hi", "hey!", "thanks", "how are you?", "yo"])("%s gets a friendly reply and no action", (t) => {
    const r = ruleTriage(t, "History essay");
    expect(r.act).toBe(false);
    expect(r.reply).not.toMatch(/extension|queued/i);
  });
  it.each(["open a powerpoint", "give me a 5 minute break", "set me up for my history essay"])("%s goes to the laptop", (t) => {
    expect(ruleTriage(t).act).toBe(true);
  });
});

describe("texting knows the session", () => {
  const ctx = (over = {}) => ({
    task: "History essay", status: "active", minutesLeft: 17, minutesIn: 8, blockMinutes: 25,
    distractionsThisBlock: { phone: 1, headDown: 2, tabs: 0 },
    today: { focusedMinutes: 52, blocks: 3, breaks: 2, distractions: 4 }, laptopPaired: true, ...over,
  });
  it("answers how long is left with the real number", () => {
    expect(ruleTriage("how long left?", ctx()).reply).toMatch(/17 min/);
    expect(ruleTriage("how long left?", ctx()).act).toBe(false);
  });
  it("sums up today from real stats", () => {
    const r = ruleTriage("how did i do today", ctx());
    expect(r.reply).toMatch(/52 min|3 blocks/);
  });
  it("turns add 10 min into an extend control", () => {
    expect(ruleTriage("add 10 min", ctx()).control).toEqual({ type: "extend", minutes: 10 });
    expect(ruleTriage("5 more minutes pls", ctx()).control).toEqual({ type: "extend", minutes: 5 });
  });
  it("handles breaks, coming back, and ending", () => {
    expect(ruleTriage("give me a 10 minute break", ctx()).control).toEqual({ type: "break", minutes: 10 });
    expect(ruleTriage("im back", ctx({ status: "break" })).control).toEqual({ type: "resume" });
    expect(ruleTriage("i'm done for today", ctx()).control).toEqual({ type: "stop" });
  });
  it("gives a concrete next step when stuck", () => {
    const r = ruleTriage("i'm stuck", ctx());
    expect(r.act).toBe(false);
    expect(r.reply).toMatch(/History essay/);
  });
  it("doesn't repeat what it just said", () => {
    const seen = new Set<string>();
    let recent: string[] = [];
    for (let i = 0; i < 4; i++) {
      const r = ruleTriage("thanks", { ...ctx(), recentMessages: recent }, () => 0);
      expect(seen.has(r.reply)).toBe(false);
      seen.add(r.reply); recent = [...recent, r.reply];
    }
  });
});

describe("reading the model's answer", () => {
  it("accepts JSON, JSON in prose or a fence, and plain text", async () => {
    const { parseTriage } = await import("@/lib/chat-triage");
    expect(parseTriage('{"act":false,"reply":"Lima!"}')).toEqual({ reply: "Lima!", act: false, control: undefined });
    expect(parseTriage('Sure:\n```json\n{"act":true,"reply":"on it","control":null}\n```')).toMatchObject({ reply: "on it", act: true });
    expect(parseTriage("The capital of Peru is Lima.")).toEqual({ reply: "The capital of Peru is Lima.", act: false });
    expect(parseTriage("{broken")).toBeNull();
  });
  it("never answers a random question with a feature list when the AI is down", () => {
    for (const t of ["what's the capital of peru?", "why is the sky blue", "i love pizza"]) {
      expect(ruleTriage(t, "History essay").reply).not.toMatch(/set me up|open a powerpoint|I can/i);
    }
    const r = ruleTriage("i love pizza", "History essay");
    expect(r.reply).not.toMatch(/set me up|open a powerpoint|I can/i);
  });
});

describe("voice tags", () => {
  it("removes ElevenLabs expression tags from replies", async () => {
    const { stripVoiceTags, parseTriage } = await import("@/lib/chat-triage");
    expect(stripVoiceTags("[happy] Yo! Good to see you [laughs] back.")).toBe("Yo! Good to see you back.");
    expect(parseTriage('{"act":false,"reply":"[happy] Yo!"}')?.reply).toBe("Yo!");
    expect(stripVoiceTags("keep [1] this")).toBe("keep [1] this");
  });
});
