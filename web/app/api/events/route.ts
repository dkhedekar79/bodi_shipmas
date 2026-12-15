import { authenticate } from "@/lib/core";
import { readJson, route, options, rateLimit } from "@/lib/http";
import { applySessionEvent } from "@/lib/session-events";

export const OPTIONS = options;

export const POST = route(async (req) => {
  rateLimit(req, "events", 240, 60_000);
  const auth = await authenticate(req);
  return applySessionEvent(auth, await readJson(req, 4096));
});
