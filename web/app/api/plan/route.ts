import { json, readJson, route, options, rateLimit, HttpError } from "@/lib/http";
import { authenticate } from "@/lib/core";
import { planWeb } from "@/lib/web-planner";

export const OPTIONS = options;
export const maxDuration = 35;

// Web control: turn a typed message into a validated command proposal (not queued).
export const POST = route(async (req) => {
  rateLimit(req, "plan", 20, 60_000);
  const a = await authenticate(req, "web");
  const body = await readJson(req);
  const text = typeof body.text === "string" ? body.text.slice(0, 500) : "";
  if (!text.trim()) throw new HttpError(400, "text_required");
  const plan = await planWeb(text, a.session.task);
  if (plan.ok && plan.command.type === "setup_workspace") plan.command.payload.urls = [];
  return json(plan);
});
