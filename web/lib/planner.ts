// Pure, client-safe command schema, validation and rule-based planner.
export type CommandType = "setup_workspace" | "start_focus" | "start_break" | "stop_focus" | "agent_task";
export interface Command { type: CommandType; payload: Record<string, unknown>; }
export type PlanResult = { ok: true; command: Command } | { ok: false; clarification: string };

export const URL_ALLOWLIST = ["docs.new", "docs.google.com", "wikipedia.org", "en.wikipedia.org", "scholar.google.com", "khanacademy.org", "www.khanacademy.org", "sheets.new", "slides.new"];

export function allowedUrl(u: unknown): string | null {
  if (typeof u !== "string" || u.length > 300) return null;
  try {
    const url = new URL(u);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    const h = url.hostname.toLowerCase();
    return URL_ALLOWLIST.includes(h) ? url.toString() : null;
  } catch { return null; }
}

const cleanText = (s: unknown, max: number) =>
  typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Validate a command against the shared contract. Throws string error on failure. */
export function validateCommand(type: unknown, payload: unknown): Command {
  const p = (payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {}) as Record<string, unknown>;
  const dur = (v: unknown, lo: number, hi: number) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < lo || n > hi) throw `duration must be an integer ${lo}-${hi}`;
    return n;
  };
  switch (type) {
    case "setup_workspace": {
      const task = cleanText(p.task, 200); if (!task) throw "task required";
      const urlsIn = Array.isArray(p.urls) ? p.urls : [];
      if (urlsIn.length > 3) throw "max 3 urls";
      const urls = urlsIn.map(allowedUrl);
      if (urls.some((u) => !u)) throw "url not on allowlist";
      const outlineIn = Array.isArray(p.outline) ? p.outline : [];
      if (outlineIn.length > 6) throw "max 6 outline items";
      const outline = outlineIn.map((o) => cleanText(o, 80)).filter(Boolean);
      return { type, payload: { task, duration: dur(p.duration, 1, 90), urls, outline } };
    }
    case "start_focus": {
      const task = cleanText(p.task, 200); if (!task) throw "task required";
      return { type, payload: { task, duration: dur(p.duration, 1, 90) } };
    }
    case "start_break": return { type, payload: { duration: dur(p.duration ?? 5, 1, 30) } };
    case "stop_focus": return { type, payload: {} };
    case "agent_task": {
      // Free-form request for the Bodi agent; the paired extension runs the tool loop (see lib/agent.ts).
      const text = cleanText(p.text, 1000); if (!text) throw "text required";
      return { type, payload: { text } };
    }
    default: throw "unsupported command type";
  }
}

function titleCase(s: string) { return s.replace(/\b\w/g, (c) => c.toUpperCase()); }

export function outlineFor(task: string): string[] {
  const t = task.toLowerCase();
  if (/essay|report|paper|write|writing|article|blog/.test(t)) return ["Introduction", "Evidence", "Conclusion"];
  if (/revis|study|exam|test|quiz|learn/.test(t)) return ["Skim the topic", "Active recall", "Practice questions", "Review mistakes"];
  if (/code|bug|build|feature|app|deploy/.test(t)) return ["Define the goal", "Smallest working step", "Test", "Commit"];
  return ["Define done", "First small step", "Deep work", "Wrap up"];
}

function urlsFor(task: string): string[] {
  const t = task.toLowerCase();
  if (/essay|report|paper|write|writing|article|notes?/.test(t)) return ["https://docs.new"];
  if (/history|science|biology|research|geography/.test(t)) return ["https://docs.new", "https://en.wikipedia.org"];
  return ["https://docs.new"];
}

/** Deterministic fallback planner: start / break / stop + task + duration. */
export function rulePlan(text: string, contextTask?: string): PlanResult {
  const raw = cleanText(text, 500);
  const t = raw.toLowerCase();
  if (!t) return { ok: false, clarification: "Send something like: Start my history essay for 25 minutes." };
  if (/^(stop|end|quit|cancel)\b|\bstop (focus|session|timer)\b/.test(t)) return { ok: true, command: { type: "stop_focus", payload: {} } };
  const mins = /(\d{1,3})\s*(?:min(?:ute)?s?|m)\b/.exec(t);
  const hours = /(\d)\s*(?:h|hr|hrs|hour|hours)\b/.exec(t);
  let duration = mins ? +mins[1] : hours ? +hours[1] * 60 : undefined;
  if (/\bbreak\b/.test(t) && !/\b(start|begin|help)\b.*\b(essay|work|study)/.test(t)) {
    return { ok: true, command: { type: "start_break", payload: { duration: Math.min(Math.max(duration ?? 5, 1), 30) } } };
  }
  if (duration !== undefined && (duration < 1 || duration > 90)) return { ok: false, clarification: "Focus blocks can be 1 to 90 minutes. How long do you want?" };
  if (!/\b(start|begin|help|work|focus|lock|study|revise|write|let'?s|time)\b/.test(t)) {
    return { ok: false, clarification: "I can start, pause for a break, or stop. Try: Start my history essay for 25 minutes." };
  }
  let task = raw
    .replace(/(\d{1,3})\s*(min(?:ute)?s?|m|h|hr|hrs|hour|hours)\b/gi, "")
    .replace(/\b(please|can you|could you|help me|i want to|i need to|let'?s|start|begin|work on|focus on|lock in on|lock in|give me|for|on|my|a|the|me|of|timer|session|now)\b/gi, " ")
    .replace(/[.!?,]/g, " ").replace(/\s+/g, " ").trim();
  if (!task) task = contextTask || "Focus session";
  task = titleCase(task).slice(0, 200);
  const d = duration ?? 25;
  return { ok: true, command: { type: "setup_workspace", payload: { task, duration: d, urls: urlsFor(task), outline: outlineFor(task) } } };
}
