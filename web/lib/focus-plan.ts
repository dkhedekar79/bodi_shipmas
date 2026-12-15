// Bodi's set-up plan for a focus block: what it will do in Chrome before the timer starts.
// Pure and client-safe (unit-tested). The route asks an AI provider first and falls back to rulePlan.

export interface PlanStep { say: string; do: string; }
export interface FocusPlan { intro: string; steps: PlanStep[]; minutes: number; closing: string; }

const clean = (s: unknown, max: number) =>
  typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
const clampMinutes = (n: unknown, fallback: number) => {
  const m = Math.round(Number(n));
  return Number.isFinite(m) && m >= 1 && m <= 90 ? m : fallback;
};

export const FOCUS_PLAN_PROMPT = `You are Bodi, a friendly focus buddy that can control the user's Chrome browser.
The user typed a task and a timer length. Before their timer starts, explain in detail what you will set up for them.
Return JSON only, no prose and no code fences:
{"intro": string, "steps": [{"say": string, "do": string}], "minutes": integer 1-90, "closing": string}
- intro: one short, warm sentence about the task (max 160 chars).
- steps: 2 to 5 concrete things you will do in Chrome, in order. "say" is first person, future tense, specific to the task,
  e.g. "I'll close tabs that aren't about your essay, like YouTube and Reddit. I'll ask before closing anything."
  "do" is a short imperative instruction for your browser agent, e.g. "close my distracting tabs", "open a new google doc",
  "search for photosynthesis on khan academy", "mute other tabs". Max 140 chars each.
  You can: close or mute tabs, group tabs, open sites, search a site, open a new Google Doc/Sheet/Slides, block or allow sites.
  Never promise anything else (no emails, purchases or messages). YouTube Shorts is always blocked during focus already.
- minutes: the timer length. Keep the user's length unless they ask to change it.
- closing: one sentence saying you'll then start the timer and keep them on task (max 160 chars).
If previousPlan and request are given, update previousPlan to follow the request and keep the rest.`;

type Topic = { match: RegExp; steps: (t: string) => PlanStep[] };
const TOPICS: Topic[] = [
  { match: /\b(essay|writ\w*|draft|report|article|thesis|blog|letter|statement)\b/i, steps: () => [
    { say: "I'll open a fresh Google Doc so you can start writing straight away.", do: "open a new google doc" },
  ] },
  { match: /\b(code|coding|debug\w*|program\w*|build\w*|fix\w*|javascript|python|react|repo|feature|deploy\w*)\b/i, steps: () => [
    { say: "I'll open your GitHub so the code is one click away.", do: "open github" },
  ] },
  { match: /\b(slides|present\w*|pitch|deck)\b/i, steps: () => [
    { say: "I'll open Google Slides so you can sketch the first slide.", do: "open google slides" },
  ] },
  { match: /\b(email\w*|mail|inbox)\b/i, steps: () => [
    { say: "I'll open your inbox and nothing else.", do: "open gmail" },
  ] },
  { match: /\b(exam\w*|revis\w*|stud\w*|learn\w*|read\w*|math\w*|biology|chemistry|physics|history|geography|flashcards|homework|notes?)\b/i, steps: (t) => [
    { say: `I'll look up “${t}” on Khan Academy so you have a short lesson ready.`, do: `search for ${t} on khan academy` },
  ] },
];

/** A labelled, deterministic plan used when no AI provider answers. */
export function rulePlan(task: string, minutes: number, request = ""): FocusPlan {
  const t = clean(task, 120) || "your task";
  const m = clampMinutes(/(\d{1,2})\s*(?:min|minutes?)\b/i.exec(request)?.[1] ?? minutes, 25);
  const steps: PlanStep[] = [];
  const r = request.toLowerCase();
  if (!/\b(don'?t|do not|no|keep|leave)\b[^.]*\b(close|closing|tabs?)\b/.test(r)) {
    steps.push({ say: `I'll close tabs that aren't about “${t}”, like YouTube, Reddit and social feeds. I'll ask before closing anything.`, do: "close my distracting tabs" });
  }
  steps.push(...(TOPICS.find((x) => x.match.test(t))?.steps(t) ?? [
    { say: `I'll search Google for “${t}” so your starting point is open.`, do: `search for ${t} on google` },
  ]));
  if (!/\b(no|don'?t|without)\b[^.]*\bmute\b/.test(r)) steps.push({ say: "I'll mute any other tabs playing sound.", do: "mute other tabs" });
  const open = /\bopen\s+([\w .'-]{2,40})/.exec(request)?.[1]?.trim();
  if (open) steps.push({ say: `I'll open ${open} like you asked.`, do: `open ${open}` });
  return {
    intro: `Here's how I'll set you up for “${t}”.`,
    steps: steps.slice(0, 5),
    minutes: m,
    closing: `Then I'll start your ${m}-minute timer and keep distractions blocked until it ends.`,
  };
}

/** Parse and validate model output. Throws on anything unusable. */
export function parsePlan(text: string, fallbackMinutes: number): FocusPlan {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = cleaned.indexOf("{"), end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object");
  const o = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
  const steps = (Array.isArray(o.steps) ? o.steps : [])
    .map((s) => ({ say: clean((s as PlanStep)?.say, 220), do: clean((s as PlanStep)?.do, 140) }))
    .filter((s) => s.say && s.do).slice(0, 5);
  if (!steps.length) throw new Error("no steps");
  const minutes = clampMinutes(o.minutes, fallbackMinutes);
  return {
    intro: clean(o.intro, 200) || "Here's my plan.",
    steps,
    minutes,
    closing: clean(o.closing, 200) || `Then I'll start your ${minutes}-minute timer.`,
  };
}

/** One instruction for the browser agent that runs every step in order. */
export function agentText(plan: FocusPlan) {
  return plan.steps.map((s) => s.do.replace(/[.;]+$/, "")).join(", then ").slice(0, 1000);
}
