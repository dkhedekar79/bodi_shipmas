import { json, readJson, route, options, rateLimit, HttpError } from "@/lib/http";
import { authenticate } from "@/lib/core";
import { interactiveProviders, interactiveReply, stripVoiceTags } from "@/lib/interactive-providers";
import { FOCUS_PLAN_PROMPT, parsePlan, rulePlan, type FocusPlan } from "@/lib/focus-plan";

export const OPTIONS = options;
export const maxDuration = 35;

// "See what Bodi can do for you": Bodi explains what it will set up in Chrome before the timer starts.
// Nothing is queued here; the dashboard queues the plan only after the user says "Let's go".
export const POST = route(async (req) => {
  rateLimit(req, "focus-plan", 20, 60_000);
  await authenticate(req, "web");
  const body = await readJson(req);
  const task = typeof body.task === "string" ? body.task.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  if (!task) throw new HttpError(400, "task_required");
  const minutes = Math.min(90, Math.max(1, Math.round(Number(body.minutes) || 25)));
  const request = typeof body.request === "string" ? body.request.replace(/\s+/g, " ").trim().slice(0, 400) : "";
  const previous = body.previous && typeof body.previous === "object" ? body.previous as FocusPlan : undefined;
  const input = { task, minutes, ...(request && { request }), ...(previous && request && { previousPlan: previous }) };

  for (const provider of interactiveProviders()) {
    try {
      const { content } = await interactiveReply(provider, FOCUS_PLAN_PROMPT, input, "plan");
      const plan = parsePlan(stripVoiceTags(content), minutes);
      return json({ plan, engine: provider.name });
    } catch {
      console.warn("focus_plan_provider_fallback", provider.name);
    }
  }
  return json({ plan: rulePlan(task, minutes, request), engine: "rules" });
});
