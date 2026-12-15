import type { FocusBlock } from "./app-client";

const topics = [
  { match: /\b(essay|writ\w*|draft|report|article|thesis)\b/i, first: "Start with a working title and three points you want to make.", action: "Open a writing document", extra: "Find sources for the outline" },
  { match: /\b(code|coding|debug\w*|program\w*|build|fix|javascript|python|react|repo)\b/i, first: "Pick one change you can test before the timer ends.", action: "Find the relevant documentation", extra: "Open my GitHub repositories" },
  { match: /\b(exam\w*|revis\w*|stud\w*|learn\w*|read\w*|math\w*|biology|chemistry|physics|flashcards)\b/i, first: "Try recalling the topic first, then use your notes to fill the gaps.", action: "Find a short lesson", extra: "Find practice questions" },
  { match: /\b(slides|present\w*|pitch|deck)\b/i, first: "Write the takeaway first, then sketch the opening slide.", action: "Open Google Slides", extra: "Find supporting examples" },
  { match: /\b(email\w*|mail|inbox)\b/i, first: "Pick the three replies that matter most.", action: "Open my inbox", extra: "Open my calendar" },
];

const ignore = new Set("the and for from with want need work finish start this that into some today".split(" "));
function words(task: string) {
  return new Set((task.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(w => !ignore.has(w)));
}

/** Compare locally. Never send drafts, browsing history or prior tasks to the agent. */
export function suggest(task: string, blocks: Pick<FocusBlock, "task" | "plannedMinutes" | "outcome" | "distractions">[]) {
  const topic = topics.find(t => t.match.test(task));
  const tokens = words(task);
  const past = blocks.filter(b => b.outcome !== "in_progress").slice(0, 40);
  const related = past.filter(b => Array.from(words(b.task)).some(w => tokens.has(w)) || topic?.match.test(b.task));
  const sample = related.length ? related : past;
  const completed = sample.filter(b => b.outcome === "completed" && b.plannedMinutes >= 1 && b.plannedMinutes <= 90);
  const lengths = completed.map(b => b.plannedMinutes).sort((a,b) => a-b);
  const minutes = lengths.length ? lengths[Math.floor((lengths.length - 1)/2)] : null;
  const habit = minutes ? related.length
    ? `You’ve completed a similar session with a ${minutes}-minute timer.`
    : `Your recent completed sessions suggest a ${minutes}-minute orbit.` : "";
  const tabs = sample.filter(b => b.distractions.tabs > 0).length;
  const phones = sample.filter(b => b.distractions.phone > 0).length;
  const tip = phones >= 2 && phones >= tabs ? "Your phone came up in several sessions. Try leaving it out of reach."
    : tabs >= 2 ? "Tab switches interrupted several sessions. Try muting unrelated tabs."
    : topic?.first ?? "Choose one concrete result to finish before the timer ends.";
  const actions = [topic?.action ?? "Find relevant work tabs", tabs >= 2 ? "Mute other tabs" : topic?.extra ?? "Find a useful reference"];
  return { habit, tip, minutes, actions };
}
