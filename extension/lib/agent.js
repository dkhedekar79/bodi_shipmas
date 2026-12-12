// Client side of the Bodi agent loop. The backend (POST /api/agent) decides the next Chrome actions
// with the server's configured provider; we run them here and send the results back,
// until it replies with a summary. No model key ever lives in the extension.
import { api } from "./api.js";

export const MAX_TURNS = 10;
const RESULT_MAX = 6000;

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

/**
 * Run one request to completion.
 * @param {string} goal   what the user asked for
 * @param {object} o      { token, tools, source, commandId, onUpdate(state) }
 * @returns {Promise<{ reply, steps, engine, simulated }>}
 */
export async function runAgent(goal, { token, tools, source, commandId, onUpdate = () => {} }) {
  const steps = [];
  const log = [];
  let engine = "rules", simulated = true;
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const r = await api.agentStep(token, { goal, steps, source, commandId, previousEngine: engine, localTime: new Date().toString() });
    engine = r.engine || engine; simulated = r.simulated !== false;
    if (r.done) return { reply: String(r.reply || "Done."), steps: log, engine, simulated };
    for (const a of (r.actions || []).slice(0, 6)) {
      let result;
      if (a.rejected) result = { ok: false, error: a.rejected };
      else if (typeof tools[a.name] !== "function") result = { ok: false, error: "this version of the Bodi extension can't do that yet" };
      else {
        try { result = await tools[a.name](a.args || {}); }
        catch (e) { result = { ok: false, error: String(e?.message || e).slice(0, 200) }; }
      }
      steps.push({ id: a.id, name: a.name, args: a.args || {}, result: compact(result) });
      log.push({ name: a.name, ok: result?.ok !== false, summary: result?.summary || result?.error || null });
      onUpdate({ steps: log, engine, simulated });
    }
  }
  const done = log.filter((s) => s.ok && s.summary).map((s) => s.summary).join(" ");
  return { reply: done ? `${done} (I stopped there.)` : "I couldn't finish that one.", steps: log, engine, simulated };
}
