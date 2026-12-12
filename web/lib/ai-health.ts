import "server-only";
// The last AI call per flow (triage, agent), shown on /api/status so a silent fallback is visible.
// Stored in webhook_hits under "ai:<flow>"; result is provider + ok/error reason, never content.
import { db } from "./db";

export async function recordAi(flow: "triage" | "agent", provider: string, outcome: string) {
  const result = `${provider}:${outcome}`.replace(/\s+/g, " ").slice(0, 80);
  if (outcome !== "ok") console.warn("ai_call_failed", { flow, result });
  await db().recordWebhook(`ai:${flow}`, result).catch(() => undefined);
}

export const errorReason = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 70);
