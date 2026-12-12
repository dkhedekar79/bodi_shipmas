import { json, readJson, route, options, rateLimit, HttpError } from "@/lib/http";
import { authenticate } from "@/lib/core";
import { plan } from "@/lib/ai";

export const OPTIONS = options;

// Web control: turn a typed message into a validated command proposal (not queued).
export const POST = route(async (req) => {
  rateLimit(req, "plan", 20, 60_000);
  const a = await authenticate(req, "web");
  const body = await readJson(req);
  const text = typeof body.text === "string" ? body.text.slice(0, 500) : "";
  if (!text.trim()) throw new HttpError(400, "text_required");
  return json(await plan(text, a.session.task));
});
