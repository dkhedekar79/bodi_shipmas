// Client side of the Bodi agent loop. The backend (POST /api/agent) decides the next Chrome actions
// with the server's configured provider; we run them here and send the results back,
// until it replies with a summary. No model key ever lives in the extension.
import { api } from "./api.js";

export const MAX_TURNS = 30;
const RESULT_MAX = 8000;
// A stuck page must never freeze Bodi: every action gets a deadline, then the loop moves on.
export const TOOL_TIMEOUT_MS = 30_000;
const SLOW_TOOLS = { close_tabs: 50_000, research: 45_000 }; // close_tabs waits up to 45 s for the user's OK
const IMAGE_MAX_CHARS = 1_400_000; // base64; the server rejects larger screenshots

function compact(result) {
  let s;
  try { s = JSON.stringify(result ?? null); } catch { s = JSON.stringify({ ok: false, error: "unserialisable result" }); }
  if (s.length <= RESULT_MAX) return result;
  if (Array.isArray(result?.tabs)) {
    const r = { ...result, tabs: result.tabs.map(({ id, title, host, active, audible }) => ({ id, title: title.slice(0, 60), host, active, audible })) };
    if (JSON.stringify(r).length <= RESULT_MAX) return r;
  }
  return { ok: result?.ok ?? true, summary: result?.summary, note: "result truncated", text: s.slice(0, RESULT_MAX - 200) };
}

/** Run one tool with a deadline. Never throws. */
export async function runTool(tools, action, timeouts = {}) {
  if (action.rejected) return { ok: false, error: action.rejected };
  const fn = tools[action.name];
  if (typeof fn !== "function") return { ok: false, error: "this version of the Bodi extension can't do that yet" };
  const ms = timeouts[action.name] ?? SLOW_TOOLS[action.name] ?? timeouts.default ?? TOOL_TIMEOUT_MS;
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, error: `That took longer than ${Math.round(ms / 1000)} seconds, so Bodi moved on. The page may still be busy.`, timedOut: true }), ms);
  });
  try {
    return await Promise.race([Promise.resolve().then(() => fn(action.args || {})), late]);
  } catch (e) {
    return { ok: false, error: String(e?.message || e).slice(0, 200) };
  } finally {
    clearTimeout(timer);
  }
}

/** Split a screenshot out of a tool result: the image goes to the server once, the step keeps a note. */
export function takeImage(result) {
  const image = result?.image;
  if (!image || typeof image.data !== "string") return { result, image: null };
  const { image: _, ...rest } = result;
  if (image.data.length > IMAGE_MAX_CHARS) return { result: { ...rest, ok: false, error: "The screenshot was too large to send." }, image: null };
  return { result: { ...rest, screenshot: "attached to this turn" }, image: { mime: image.mime || "image/jpeg", data: image.data } };
}

/**
 * Several close_tabs in one turn (say "distracting" and "duplicates") become one closure, so the
 * user answers a single prompt instead of waiting through one per batch.
 */
export function mergeClosures(actions) {
  const closures = actions.filter((a) => a.name === "close_tabs" && !a.rejected);
  if (closures.length < 2) return actions;
  const first = { ...closures[0], args: { ...closures[0].args, tabIds: [...new Set(closures.flatMap((a) => a.args?.tabIds || []))] } };
  return actions.map((a) => a === closures[0] ? first : closures.includes(a) ? { ...a, mergedInto: first } : a);
}

function mergedResult(first) {
  if (first?.ok === false) return { ...first, note: "asked together with the closure above" };
  return { ok: true, note: "closed together with the closure above" };
}

/**
 * Run one request to completion.
 * @param {string} goal   what the user asked for
 * @param {object} o      { token, tools, source, commandId, onUpdate(state), step?, timeouts? }
 * @returns {Promise<{ reply, steps, engine, simulated }>}
 */
export async function runAgent(goal, { token, tools, source, commandId, onUpdate = () => {}, step = api.agentStep, timeouts }) {
  const steps = [];
  const log = [];
  let engine = "rules", simulated = true;
  let images = []; // screenshots taken since the last server call, sent exactly once
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const r = await step(token, { goal, steps, source, commandId, previousEngine: engine, localTime: new Date().toString(), ...(images.length && { images }) });
    images = [];
    engine = r.engine || engine; simulated = r.simulated !== false;
    if (r.done) return { reply: String(r.reply || "Done."), steps: log, engine, simulated };
    const actions = mergeClosures((r.actions || []).slice(0, 6));
    const done = new Map();
    for (const a of actions) {
      const { result, image } = a.mergedInto ? { result: mergedResult(done.get(a.mergedInto)), image: null } : takeImage(await runTool(tools, a, timeouts));
      done.set(a, result);
      if (image) images = [{ stepId: a.id, ...image }]; // only the newest screenshot is worth sending
      steps.push({ id: a.id, name: a.name, args: a.args || {}, result: compact(result) });
      log.push({ name: a.name, ok: result?.ok !== false, summary: result?.summary || result?.error || null });
      onUpdate({ steps: log, engine, simulated });
    }
  }
  const finished = log.filter((s) => s.ok && s.summary).map((s) => s.summary).join(" ");
  return { reply: finished ? `${finished} (I stopped there.)` : "I couldn't finish that one.", steps: log, engine, simulated };
}
