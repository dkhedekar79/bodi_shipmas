import { json, readJson, route, options, rateLimit, HttpError } from "@/lib/http";
import { authenticate } from "@/lib/core";
import { interactiveAgentTurn } from "@/lib/interactive-agent";
import { agentTurn } from "@/lib/agent";
import { parseSteps } from "@/lib/agent-tools";
import { interactiveProviders, isInteractiveEngine } from "@/lib/interactive-providers";
import { db } from "@/lib/db";

export const OPTIONS = options;
export const maxDuration = 40;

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
  const previousEngine = isInteractiveEngine(body.previousEngine) ? body.previousEngine : undefined;
  let useInteractive = false;
  if (previousEngine || (!steps.length && interactiveProviders().length)) {
    if (typeof body.commandId === "string" && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(body.commandId)) {
      const command = await db().getCommand(a.session.id, body.commandId);
      const text = typeof command?.payload.text === "string" ? command.payload.text.replace(/\s+/g, " ").trim().slice(0, 1000) : null;
      useInteractive = command?.type === "agent_task" && (command.source === "web" || command.source === "sms") && text === goal;
    } else if (body.commandId == null) {
      useInteractive = body.source === "popup";
    }
  }
  const context = { task: active ? a.session.task : null, status: a.session.status, localTime };
  return json(useInteractive ? await interactiveAgentTurn(goal, steps, context, previousEngine) : await agentTurn(goal, steps, context));
});
