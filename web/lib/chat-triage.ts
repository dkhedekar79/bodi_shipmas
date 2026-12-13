import "server-only";
// First look at an inbound text: answer like a friend who knows how the session is going, and decide whether
// the laptop needs to do anything. "hi" and "how long left?" get answered here; "add 10 min" and "I'm back"
// become a session control; "set me up for my essay" goes to the agent on the laptop.
import { interactiveProviders, interactiveReply } from "./interactive-providers";
import { ruleAgentTurn } from "./agent-tools";
import { recordAi, errorReason } from "./ai-health";

export type Control =
  | { type: "extend"; minutes: number }
  | { type: "break"; minutes: number }
  | { type: "resume" }
  | { type: "stop" };

export interface Triage { reply: string; act: boolean; engine: string; control?: Control }

/** What Bodi knows about the person right now. Built from the session and its event feed. */
export interface ChatContext {
  task?: string | null;
  status?: string | null;
  minutesLeft?: number | null;
  minutesIn?: number | null;
  blockMinutes?: number | null;
  distractionsThisBlock?: { phone: number; headDown: number; tabs: number };
  lastDistraction?: { kind: string; minutesAgo: number } | null;
  today?: { focusedMinutes: number; blocks: number; breaks: number; distractions: number };
  laptopPaired?: boolean;
  recentMessages?: string[];
  conversation?: { from: "them" | "bodi"; text: string }[];
}

export const TRIAGE_INSTRUCTIONS = `You are Bodi, texting with a student or builder you help stay focused. You're a chill, warm, slightly playful friend who actually knows how their session is going. Replies are natural texts: usually 1-2 sentences, longer (up to about 500 characters) only when they ask a real question that needs it, no corporate phrases, never "I've sent that to your extension", at most one emoji, and never repeat a line from recentMessages or conversation: vary your wording every time.
Context JSON has their message plus live session facts: task, status (active = focusing, break, or ended), minutesLeft, minutesIn, blockMinutes, distractionsThisBlock, lastDistraction, today (focusedMinutes, blocks, breaks, distractions), laptopPaired, and the recent conversation. Use these real numbers; never invent stats.
Bodi can act on their laptop's Chrome: open apps and sites, make new Docs/Slides/Sheets, set up a study workspace, block distracting sites, start focus timers and breaks, draft emails and calendar events, tidy tabs.
Decide what this text needs:
- Small talk, greetings, thanks, feelings, jokes, questions about Bodi: act=false, just reply like a friend (you may suggest one thing you could set up).
- ANY other question or random message (facts, homework or study help, explaining a concept, advice, recommendations, opinions, quick maths, a joke, "what's the capital of Peru"): act=false and actually answer it, accurately and specifically, like a smart friend would. Never dodge with a list of what Bodi can do. Only mention your features if they literally ask what you can do.
- Questions about their session ("how long left", "how did I do today", "how many times did I get distracted", "what should I do next"): act=false, answer directly from the context facts. For "what next", give one concrete small step for their task.
- Session controls, answered with "control" (and act=true):
  - more time on the current block ("add 10 min", "extend", "5 more minutes"): {"type":"extend","minutes":N}
  - a break ("give me 5", "break", "pause"): {"type":"break","minutes":N} (default 5, max 30)
  - back from a break ("I'm back", "resume", "back to work"): {"type":"resume"}
  - end focus ("I'm done", "end session", "stop the timer"): {"type":"stop"}
- Anything else to do, open, make, set up, block, schedule or change on the laptop: act=true, no control, reply with a quick natural heads-up of what you're about to do (don't claim it's done).
- If they sound stressed, tired or stuck, be kind first, then offer one concrete next step or a break.
Plain text only: no stage directions, voice or emotion tags like [happy] or [laughs], no markdown.
Return JSON only: {"act": true|false, "reply": "...", "control": null | {...}}`;

const SMALL_TALK = /^(hi|hey|heyy+|hello|yo|sup|wassup|what'?s up|hiya|gm|good (morning|afternoon|evening|night)|gn|thanks?( you)?|thx|ty|cheers|ok(ay)?|k|cool|nice|lol|lmao|haha+|how are (you|u)|how'?s it going|you there\??|bodi\??|who are you\??|what can you do\??)[!.?\s]*$/i;

/** Pick a line, skipping ones Bodi said recently, so replies don't repeat. */
function pick(lines: string[], recent: string[] = [], rand: () => number = Math.random) {
  const seen = new Set(recent.map((r) => r.trim().toLowerCase()));
  const fresh = lines.filter((l) => !seen.has(l.trim().toLowerCase()));
  const pool = fresh.length ? fresh : lines;
  return pool[Math.floor(rand() * pool.length) % pool.length];
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const mins = (n: number) => (n >= 60 ? `${Math.floor(n / 60)}h${n % 60 ? ` ${n % 60}m` : ""}` : plural(n, "min"));
const numberIn = (t: string) => {
  const m = t.match(/(\d{1,3})\s*(?:more\s*)?(?:m\b|min|mins|minutes?)?/);
  return m ? Number(m[1]) : null;
};

const STATUS_Q = /\b(how (long|much (time|longer))|time left|minutes? left|how many min|when('?s| is| am| do) (it|this|my|i)\b.*\b(over|done|end|finish|break)|when('?s| is) my break|am i (done|almost done))\b/i;
const STATS_Q = /\b(how (did|am|have) i (do|doing|done|been)|my (stats|progress|score)|stats|progress|how focused|how many (times|distractions)|did i get distracted|today'?s? (summary|recap))\b/i;
const NEXT_Q = /\b(what (should|do|can) i (do|work on|start)( next| now)?|what'?s next|next step|i'?m (stuck|lost|bored|overwhelmed|confused)|where (do|should) i start|help me focus)\b/i;
const EXTEND = /\b(add|extend|another|plus|give me|\+)\s*(\d{1,3})?\s*(more\s*)?(m\b|min|mins|minutes?)\b|\b(\d{1,3})\s*more\s*(m\b|min|mins|minutes?)\b|\bextend\b|\bmore time\b/i;
const BREAK = /\b(break|breather|pause|rest|time ?out)\b/i;
const RESUME = /\b(i'?m back|back now|im back|back to work|resume|unpause|let'?s go( again)?|ready to (work|focus|go))\b/i;
const STOP = /\b(i'?m done|im done|end (my |the |this )?(session|focus|block|timer)|stop (my |the |this )?(session|focus|block|timer)|finish (my |the |this )?(session|block)|done for (today|now|the day)|call it a day)\b/i;

/** Deterministic-shaped fallback when no AI provider answers. Still varied, and still uses the real numbers. */
export function ruleTriage(text: string, ctxOrTask?: ChatContext | string | null, rand: () => number = Math.random): Triage {
  const ctx: ChatContext = typeof ctxOrTask === "string" ? { task: ctxOrTask } : ctxOrTask ?? {};
  const t = text.trim();
  const lower = t.toLowerCase();
  const task = ctx.task || null;
  const recent = [...(ctx.recentMessages ?? []), ...(ctx.conversation ?? []).filter((c) => c.from === "bodi").map((c) => c.text)];
  const say = (lines: string[]) => pick(lines, recent, rand);
  const reply = (lines: string[], extra: Partial<Triage> = {}): Triage => ({ reply: say(lines), act: false, engine: "rules", ...extra });
  const active = ctx.status === "active", onBreak = ctx.status === "break";
  const left = ctx.minutesLeft ?? null;

  if (SMALL_TALK.test(t)) {
    if (/thank|thx|\bty\b|cheers/.test(lower)) return reply(["anytime 🙌", "of course! go crush it", "no worries, I got you", "always. now back to it 😤", "happy to help!"]);
    if (/what can you do|who are you/.test(lower)) return reply([
      "I'm Bodi! Text me stuff like \"set me up for my history essay\", \"open a powerpoint\", \"add 10 min\" or \"how long left?\" and I'll handle it.",
      "I'm your focus buddy. I can set up your laptop, run your timer, give you breaks and tell you how you're doing. Try \"set me up for chem\".",
    ]);
    if (/how are|how'?s it/.test(lower)) return reply([
      `doing good! ${task ? `how's ${task} going?` : "what are we working on today?"}`,
      `all good here 😌 ${task && active && left != null ? `${mins(left)} left on ${task}, you got this` : "you?"}`,
      `vibing. ${task ? `you holding up on ${task}?` : "ready to lock in on something?"}`,
    ]);
    if (/good night|\bgn\b/.test(lower)) return reply(["night! good work today 🌙", "sleep well, proud of you today", "gn! rest up 💤"]);
    return reply(task && (active || onBreak) ? [
      `hey! how's ${task} going?`, `yo 👋 still on ${task}?`, `heyy, ${active && left != null ? `${mins(left)} to go on ${task}` : "enjoying the break?"}`,
      "hey hey, what's up?", `hi! need anything for ${task}?`,
    ] : ["hey! what are we working on today?", "yo 👋 want me to set anything up?", "hey hey, what's up?", "hiii, ready to lock in on something?"]);
  }

  if (STATUS_Q.test(t)) {
    if (active && left != null) return reply([
      `${mins(left)} left on ${task}. you got this`, `${mins(left)} to go! ${ctx.minutesIn ? `${mins(ctx.minutesIn)} down already` : "keep going"} 💪`,
      `about ${mins(left)} left, then a break`, `${mins(left)} more of ${task}, almost there`,
    ]);
    if (onBreak && left != null) return reply([`${mins(left)} left on your break, enjoy it`, `break ends in ${mins(left)}. stretch, water, then back to it`, `you've got ${mins(left)} of break left 😌`]);
    return reply(["no timer running right now. want me to start one?", "nothing running at the moment. text me \"set me up for ___\" and I'll start a block", "you're not in a block right now. want 25 min on something?"]);
  }

  if (STATS_Q.test(t)) {
    const d = ctx.today, b = ctx.distractionsThisBlock;
    if (!d || (!d.blocks && !d.focusedMinutes)) return reply(["nothing logged yet today. let's change that, what are we working on?", "clean slate today! want me to start a block?"]);
    const dis = d.distractions;
    const blockBit = b && active ? ` this block: ${plural(b.phone, "phone check")}, ${plural(b.headDown, "head-down moment")}.` : "";
    return reply([
      `today: ${mins(d.focusedMinutes)} focused over ${plural(d.blocks, "block")}, ${plural(dis, "distraction")}.${blockBit} ${dis <= 2 ? "honestly elite 🔥" : "solid, let's tighten it up"}`,
      `${mins(d.focusedMinutes)} of focus today, ${plural(d.breaks, "break")}, ${plural(dis, "distraction")}.${blockBit} ${dis <= 2 ? "locked in fr" : "not bad at all"}`,
      `you've done ${plural(d.blocks, "block")} (${mins(d.focusedMinutes)}) and got pulled away ${plural(dis, "time")}.${blockBit}`,
    ]);
  }

  if (NEXT_Q.test(t)) {
    if (/stuck|lost|overwhelmed|confused/.test(lower)) return reply(task ? [
      `that's ok. pick the smallest piece of ${task} you can finish in 5 min and just do that`,
      `breathe 🫶 write down the one thing blocking you on ${task}, then we tackle just that`,
      `stuck happens. want a 5 min break first, or should I open what you need for ${task}?`,
    ] : ["that's ok 🫶 tell me what you're working on and I'll set you up with a first step", "deep breath. what's the task? I'll break it into a tiny first step"]);
    return reply(task ? [
      `next: one small, finishable chunk of ${task}. 10 minutes, no switching`, `keep it simple: write the next paragraph / problem of ${task}, then text me`,
      `knock out the easiest bit of ${task} first to get momentum`,
    ] : ["start with whatever's due soonest. want me to set up a 25 min block for it?", "tell me what's on your plate and I'll set up the first block"]);
  }

  if (STOP.test(t) && (active || onBreak)) return reply([
    `nice work today 👏 ending ${task ?? "your session"}`, "done and dusted. stopping the timer", "ending it here, good stuff today", "calling it! timer's stopping",
  ], { act: true, control: { type: "stop" } });

  if (RESUME.test(t) && onBreak) return reply([
    `welcome back 😤 restarting ${task ?? "your block"} and turning your camera back on`, "let's gooo, timer's back on", `back to ${task ?? "it"}! picking up where you left off`,
  ], { act: true, control: { type: "resume" } });

  if (EXTEND.test(t) && !BREAK.test(t) && active) {
    const n = Math.min(60, Math.max(1, numberIn(t) ?? 10));
    return reply([`added ${mins(n)}, keep cooking 🔥`, `+${n} min, you got this`, `extending by ${mins(n)}, love the momentum`, `sure, ${mins(n)} more on ${task}`],
      { act: true, control: { type: "extend", minutes: n } });
  }

  if (BREAK.test(t) && (active || onBreak) && !/\b(block|open|set ?up|schedule|calendar|remind)\b/.test(lower)) {
    const n = Math.min(30, Math.max(1, numberIn(t) ?? 5));
    return reply([`take ${mins(n)}, you earned it. I'll pause the camera`, `${mins(n)} break, go stretch 🧘`, `pausing for ${mins(n)}, grab some water`, `break time! back in ${mins(n)}`],
      { act: true, control: { type: "break", minutes: n } });
  }

  const plan = ruleAgentTurn(t, [], task ?? undefined);
  // Nothing to do on the laptop and no AI to answer: be honest rather than listing features.
  if (plan.done) return reply(/\?\s*$|^(what|why|how|who|when|where|which|can|could|should|is|are|do|does|tell me|explain)\b/i.test(t) ? [
    "good question, my brain's lagging for a sec 😅 ask me again in a minute?", "ooh I want to answer that properly, give me a minute and send it again",
    "my AI side is napping rn, try me again in a sec 🙏",
  ] : [
    "haha fair", "I hear you", task ? `noted! how's ${task} going?` : "noted! what are we working on?", "got it 👍", "say more?",
  ]);
  return reply(["on it 👍", "got you, doing that now", "say less, setting it up", "on it, give me a sec", "bet, sorting that now", "doing it 🫡"], { act: true });
}

function validControl(c: unknown, ctx: ChatContext): Control | undefined {
  if (!c || typeof c !== "object") return undefined;
  const o = c as Record<string, unknown>;
  const n = Number(o.minutes);
  switch (o.type) {
    case "extend": return ctx.status === "active" ? { type: "extend", minutes: Math.min(60, Math.max(1, Math.round(Number.isFinite(n) && n > 0 ? n : 10))) } : undefined;
    case "break": return ctx.status === "active" || ctx.status === "break" ? { type: "break", minutes: Math.min(30, Math.max(1, Math.round(Number.isFinite(n) && n > 0 ? n : 5))) } : undefined;
    case "resume": return ctx.status === "break" ? { type: "resume" } : undefined;
    case "stop": return ctx.status === "active" || ctx.status === "break" ? { type: "stop" } : undefined;
    default: return undefined;
  }
}

/** ElevenLabs agents add voice/expression tags like "[happy]" or "[laughs]". They mean nothing in a text. */
export function stripVoiceTags(text: string) {
  return text.replace(/\[(?:[a-z][a-z' -]{1,24})\]\s*/gi, "").replace(/\s+/g, " ").trim();
}

/** Read the model's answer: JSON (even wrapped in prose or a code fence), or plain text treated as a chat reply. */
export function parseTriage(content: string): { reply: string; act: boolean; control?: unknown } | null {
  const raw = content.trim();
  const clean = (r: unknown) => (typeof r === "string" ? stripVoiceTags(r).slice(0, 600) : "");
  const start = raw.indexOf("{"), end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const out = JSON.parse(raw.slice(start, end + 1));
      const reply = clean(out?.reply);
      if (reply) return { reply, act: out.act === true, control: out.control };
    } catch { /* not JSON: fall through */ }
  }
  const reply = clean(raw.replace(/^```\w*|```$/g, ""));
  return reply && !reply.startsWith("{") ? { reply, act: false } : null;
}

export async function triageText(text: string, context: ChatContext): Promise<Triage> {
  const rules = ruleTriage(text, context);
  for (const provider of interactiveProviders()) {
    try {
      const { content } = await interactiveReply(provider, TRIAGE_INSTRUCTIONS, { message: text, ...context }, "plan");
      const parsed = parseTriage(content);
      if (!parsed) { await recordAi("triage", provider.name, "unparseable reply"); continue; }
      const control = validControl(parsed.control, context);
      await recordAi("triage", provider.name, "ok");
      // The rules catch clear controls ("add 10 min", "I'm back") the model missed, so the timer always moves.
      if (!control && rules.control) return rules;
      return { reply: parsed.reply, act: parsed.act || !!control, engine: provider.name, ...(control && { control }) };
    } catch (error) {
      await recordAi("triage", provider.name, errorReason(error));
    }
  }
  return rules;
}
