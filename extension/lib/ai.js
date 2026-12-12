// The extension's single AI entry point.
//
// No AI key ever ships in the extension. All model calls go through the Bodi backend
// (https://usebodi.vercel.app/api), which holds the key as a server env var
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
