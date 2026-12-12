import { json, readJson, route, options, rateLimit, HttpError } from "@/lib/http";
import { authenticate } from "@/lib/core";
import { agentTurn } from "@/lib/agent";
import { parseSteps } from "@/lib/agent-tools";

export const OPTIONS = options;
export const maxDuration = 30;

// One step of the Bodi agent loop. The paired extension sends the request and the tool calls it has
// already run (with results); we answer with the next allow-listed Chrome actions or a final reply.
export const POST = route(async (req) => {
  rateLimit(req, "agent", 60, 60_000);
  const a = await authenticate(req, "extension");
  const body = await readJson(req, 128_000);
  const goal = typeof body.goal === "string" ? body.goal.replace(/\s+/g, " ").trim().slice(0, 1000) : "";
  if (!goal) throw new HttpError(400, "goal_required");
  const steps = parseSteps(body.steps);
  const localTime = typeof body.localTime === "string" ? body.localTime.slice(0, 80) : null;
  const active = a.session.status === "active" || a.session.status === "break";
  return json(await agentTurn(goal, steps, { task: active ? a.session.task : null, status: a.session.status, localTime }));
});
