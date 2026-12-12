// The extension's single AI entry point.
//
// No AI key ever ships in the extension. All model calls go through the Bodi backend
// (https://bodi-shipmas.vercel.app/api), which holds the key as a server env var
// (see web/README.md: Nebius Token Factory / AI_API_KEY). When the key is missing, the
// backend answers with its labelled rule-based planner, so this file works either way.
//
// To add a new AI feature: add a backend route, then one function here that calls it.
// Nothing else in the extension talks to a model.
import { api } from "./api.js";

/**
 * Turn "Start my history essay for 25 minutes" into a validated command
 * ({type: "setup_workspace" | "start_focus" | "start_break" | "stop_focus", payload}).
 * Returns { ok, command?, clarification?, engine: "nebius" | "rules", simulated }.
 * Needs the web token that belongs to a session this extension started.
 */
export async function planFocus(webToken, text) {
  if (!webToken) return { ok: false, clarification: null, engine: "none", simulated: true };
  return api.plan(webToken, text);
}

let judgeUnavailableUntil = 0;
/**
 * Ask the backend's AI whether an unclear page fits the task. Only called for pages the local
 * rules mark "unsure", during an active session, and only if the user hasn't turned it off.
 *
 * Contract for the backend route (to be added in web/, e.g. app/api/judge/route.ts):
 *   POST /api/judge   Authorization: Bearer <be_… extension token or bw_… web token>
 *   body: { task, page: { host, kind, title, query, channel }, behaviour: { dwellSec, scrollScreensPerMin }, rules: { verdict, score, relevance, reasons } }
 *   200:  { verdict: "on_task" | "off_task" | "unsure", reason: "one short sentence shown to the user" }
 * Until that route exists (404/405/501), this returns null and the local rules decide.
 */
export async function judgePageAI(token, payload, timeoutMs = 2500) {
  if (!token || Date.now() < judgeUnavailableUntil) return null;
  try {
    const r = await Promise.race([api.judge(token, payload), new Promise((_, no) => setTimeout(() => no(new Error("timeout")), timeoutMs))]);
    if (!["on_task", "off_task", "unsure"].includes(r?.verdict)) return null;
    return { verdict: r.verdict, reason: typeof r.reason === "string" ? r.reason.slice(0, 160) : null };
  } catch (e) {
    if ([404, 405, 501].includes(e?.status)) judgeUnavailableUntil = Date.now() + 10 * 60_000;
    return null;
  }
}
