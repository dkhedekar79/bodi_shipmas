import "server-only";
import { rulePlan, validateCommand, PlanResult } from "./planner";

const SYSTEM = `Convert the user message into one allowed command. Return JSON only: {"type":..., "payload":...} or {"clarification":"..."}.
Allowed types: setup_workspace {task, duration, urls, outline}; start_focus {task, duration}; start_break {duration}; stop_focus {}.
Use a duration 1-90 minutes (break 1-30), maximum 3 HTTPS URLs chosen only from: https://docs.new, https://docs.google.com, https://en.wikipedia.org, https://scholar.google.com, https://www.khanacademy.org, and maximum 6 short outline items.
Do not execute code or claim success. If ambiguous, return a clarification request.`;

export function aiConfigured() { return !!(process.env.AI_API_KEY && process.env.AI_MODEL); }

export async function plan(text: string, contextTask?: string): Promise<PlanResult & { engine: "ai" | "rules" }> {
  if (aiConfigured()) {
    try {
      const base = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        signal: AbortSignal.timeout(6000),
        headers: { "content-type": "application/json", authorization: `Bearer ${process.env.AI_API_KEY}` },
        body: JSON.stringify({
          model: process.env.AI_MODEL,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: SYSTEM },
            { role: "user", content: JSON.stringify({ message: text.slice(0, 500), currentTask: contextTask?.slice(0, 200) ?? null }) },
          ],
        }),
      });
      if (res.ok) {
        const j = await res.json();
        const out = JSON.parse(j.choices?.[0]?.message?.content ?? "{}");
        if (typeof out.clarification === "string") return { ok: false, clarification: out.clarification.slice(0, 300), engine: "ai" };
        return { ok: true, command: validateCommand(out.type, out.payload), engine: "ai" };
      }
      console.warn("ai_planner_http", res.status);
    } catch (e) {
      console.warn("ai_planner_fallback", typeof e === "string" ? e : (e as Error).name);
    }
  }
  const r = rulePlan(text, contextTask);
  if (r.ok) r.command = validateCommand(r.command.type, r.command.payload);
  return { ...r, engine: "rules" };
}
