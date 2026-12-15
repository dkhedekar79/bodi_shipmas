import { json, readJson, route, options, rateLimit, HttpError } from "@/lib/http";
import { authenticate } from "@/lib/core";
import { interactiveAgentTurn } from "@/lib/interactive-agent";
import { agentTurn, type AgentContext } from "@/lib/agent";
import { blindSteps, lockInActions, parseImages, parseSteps, ruleAgentTurn, type AgentTurn } from "@/lib/agent-tools";
import { interactiveProviders, isInteractiveEngine } from "@/lib/interactive-providers";
import { db } from "@/lib/db";
import { buildChatContext, parseExtensionConversation } from "@/lib/chat-context";

export const OPTIONS = options;
export const maxDuration = 40;

// One step of the Bodi agent loop. The paired extension sends the request and the tool calls it has
// already run (with results); we answer with the next allow-listed Chrome actions or a final reply.
export const POST = route(async (req) => {
  rateLimit(req, "agent", 60, 60_000);
  const a = await authenticate(req, "extension");
  // Room for one screenshot (about 1 MB of base64) on top of the step transcript.
  const body = await readJson(req, 1_600_000);
  const goal = typeof body.goal === "string" ? body.goal.replace(/\s+/g, " ").trim().slice(0, 1000) : "";
  if (!goal) throw new HttpError(400, "goal_required");
  const steps = parseSteps(body.steps);
  const images = parseImages(body.images, steps);
  const localTime = typeof body.localTime === "string" ? body.localTime.slice(0, 80) : null;
  const active = a.session.status === "active" || a.session.status === "break";
  let previousEngine = isInteractiveEngine(body.previousEngine) ? body.previousEngine : undefined;
  const commandId = typeof body.commandId === "string" && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(body.commandId) ? body.commandId : null;
  // Independent reads, together: each is a database round trip on every step of the agent loop.
  const [personality, command, connections, history] = await Promise.all([
    db().personalityForSession(a.session.id),
    commandId ? db().getCommand(a.session.id, commandId) : null,
    commandId ? db().listConnections(a.session.id) : null,
    commandId ? db().listEvents(a.session.id, 80) : null,
  ]);
  const context: AgentContext = { task: active ? a.session.task : null, status: a.session.status, localTime, personality };
  const respond = <T extends AgentTurn>(turn: T) => {
    if (turn.done) return json(turn);
    const { actions, ...details } = turn;
    return json({ ...details, ...lockInActions(goal, steps, actions, context.task ?? undefined) });
  };
  let useInteractive = body.commandId == null && body.source === "popup";
  if (useInteractive) {
    const conversation = parseExtensionConversation(body.conversation);
    if (conversation.length) context.chat = { conversation };
  }
  if (commandId) {
    const text = typeof command?.payload.text === "string" ? command.payload.text.replace(/\s+/g, " ").trim().slice(0, 1000) : null;
    useInteractive = command?.type === "agent_task" && (command.source === "web" || command.source === "sms") && text === goal;
    if (useInteractive && command?.source === "sms") {
      const { firstActions, engine, replyConnectionId } = command.payload;
      // The five-minute window is for picking a text up; a browsing run already under way may take longer.
      if (command.status !== "pending" || (!steps.length && Date.parse(command.expires_at) <= Date.now())) throw new HttpError(409, "command_expired");
      if (typeof replyConnectionId === "string") {
        const phone = connections?.find(c => c.id === replyConnectionId);
        if (!phone?.verified_at || !phone.consent_at || phone.revoked_at) throw new HttpError(409, "phone_disconnected");
      }
      // Only server-created, session-bound commands carry a validated first turn.
      if (engine === "rules") {
        return respond({ ...ruleAgentTurn(goal, steps, context.task ?? undefined), engine, simulated: true, telemetry: null });
      }
      if (!steps.length && Array.isArray(firstActions) && firstActions.length) {
        return respond({ done: false, actions: firstActions, engine, simulated: false, telemetry: null });
      }
      if (typeof replyConnectionId === "string") {
        context.chat = buildChatContext(a.session, (history ?? []).filter(e => e.created_at < command.created_at), true, Date.now(), replyConnectionId);
      }
      if (!previousEngine && isInteractiveEngine(engine)) previousEngine = engine;
      if (engine === "nebius") return respond(await agentTurn(goal, blindSteps(steps), context, { nebiusOnly: true, timeoutMs: 8000 }));
    }
  }
  const interactive = useInteractive && (previousEngine || (!steps.length && interactiveProviders().length));
  return respond(interactive ? await interactiveAgentTurn(goal, steps, context, previousEngine, images) : await agentTurn(goal, blindSteps(steps), context));
});
