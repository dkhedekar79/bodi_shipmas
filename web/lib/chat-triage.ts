import "server-only";
// First look at an inbound text: answer like a friend, and decide whether the laptop needs to do anything.
// "hi" gets a natural reply and no action; "set me up for my essay" gets a quick reply and goes to the agent.
import { interactiveProviders, interactiveReply } from "./interactive-providers";
import { ruleAgentTurn } from "./agent-tools";

export interface Triage { reply: string; act: boolean; engine: string; }

export const TRIAGE_INSTRUCTIONS = `You are Bodi, texting with a student or builder you help stay focused. You talk like a chill, warm friend: short, casual, natural (1-2 sentences, under 200 characters), a little playful, no corporate phrases, no "I've sent that to your extension", at most one emoji.
Bodi can act on their laptop's Chrome: open apps and sites, make new Docs/Slides/Sheets, set up a study workspace, block distracting sites, start focus timers and breaks, draft emails and calendar events, tidy tabs.
Decide if this text needs something done on the laptop.
- Small talk, greetings, thanks, feelings, questions about Bodi, or anything you can just answer: act=false, reply naturally (you can suggest something you could set up if it fits).
- A request to do, open, make, set up, block, time, pause, schedule or change something: act=true, reply with a quick natural heads-up of what you're about to do (don't claim it's done).
- If they sound stressed or stuck, be kind, and offer a concrete next step.
Context JSON has their message, their current task and focus status, and recentMessages.
Return JSON only: {"act": true|false, "reply": "..."}`;

const SMALL_TALK = /^(hi|hey|heyy+|hello|yo|sup|wassup|what'?s up|hiya|gm|good (morning|afternoon|evening|night)|gn|thanks?( you)?|thx|ty|cheers|ok(ay)?|k|cool|nice|lol|lmao|haha+|how are (you|u)|how'?s it going|you there\??|bodi\??|who are you\??|what can you do\??)[!.?\s]*$/i;

const pick = <T,>(xs: T[], seed: string) => xs[[...seed].reduce((a, c) => a + c.charCodeAt(0), 0) % xs.length];

/** Deterministic fallback when no AI provider answers. */
export function ruleTriage(text: string, task?: string | null): Triage {
  const t = text.trim();
  if (SMALL_TALK.test(t)) {
    const lower = t.toLowerCase();
    const reply = /thank|thx|ty|cheers/.test(lower) ? pick(["anytime 🙌", "of course! go crush it", "no worries, I got you"], t)
      : /what can you do|who are you/.test(lower) ? "I'm Bodi! Text me stuff like \"set me up for my history essay\", \"open a powerpoint\" or \"give me a 5 min break\" and I'll sort your laptop."
      : /how are|how'?s it/.test(lower) ? `doing good! ${task ? `how's ${task} going?` : "what are we working on today?"}`
      : /good night|gn/.test(lower) ? "night! good work today 🌙"
      : pick([`hey! ${task ? `how's ${task} going?` : "what are we working on?"}`, `yo 👋 ${task ? `still on ${task}?` : "want me to set anything up?"}`, "hey hey, what's up?"], t);
    return { reply, act: false, engine: "rules" };
  }
  const plan = ruleAgentTurn(t, [], task ?? undefined);
  if (plan.done) return { reply: plan.reply, act: false, engine: "rules" };
  return { reply: pick(["on it 👍", "got you, doing that now", "say less, setting it up"], t), act: true, engine: "rules" };
}

export async function triageText(text: string, context: { task?: string | null; status?: string | null; recentMessages?: string[] }): Promise<Triage> {
  for (const provider of interactiveProviders()) {
    try {
      const { content } = await interactiveReply(provider, TRIAGE_INSTRUCTIONS, { message: text, ...context }, "plan");
      const out = JSON.parse(content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
      const reply = typeof out?.reply === "string" ? out.reply.replace(/\s+/g, " ").trim().slice(0, 320) : "";
      if (reply && typeof out.act === "boolean") return { reply, act: out.act, engine: provider.name };
    } catch {
      console.warn("triage_provider_fallback", provider.name);
    }
  }
  return ruleTriage(text, context.task);
}
