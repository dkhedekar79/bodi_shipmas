import { json, readJson, route, options, rateLimit, HttpError } from "@/lib/http";
import { planWeb } from "@/lib/web-planner";

export const OPTIONS = options;
export const maxDuration = 35;

// Public, no-login demo of the planner. Plans only: nothing is queued, texted or opened.
export const POST = route(async (req) => {
  rateLimit(req, "demoplan", 10, 60_000);
  const body = await readJson(req, 2048);
  const text = typeof body.text === "string" ? body.text.slice(0, 500) : "";
  if (!text.trim()) throw new HttpError(400, "text_required");
  const task = typeof body.task === "string" ? body.task.slice(0, 200) : undefined;
  return json(await planWeb(text, task));
});
