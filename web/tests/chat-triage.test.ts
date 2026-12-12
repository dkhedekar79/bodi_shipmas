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
