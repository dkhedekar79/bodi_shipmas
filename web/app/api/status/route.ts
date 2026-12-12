import { connection } from "next/server";
import { json, route, options } from "@/lib/http";
import { db } from "@/lib/db";
import { aiConfigured } from "@/lib/ai";
import { getNebiusConfig } from "@/lib/nebius";
import { liveMessaging, webhookConfigured } from "@/lib/messaging";
import { configuredWebPlanner } from "@/lib/web-planner";
import { interactiveProviders } from "@/lib/interactive-providers";

export const OPTIONS = options;

export const GET = route(async () => { await connection(); return json({
  database: db().kind,
  aiPlanner: aiConfigured() ? "nebius" : "rules",
  webPlanner: configuredWebPlanner(),
  nebiusModel: getNebiusConfig()?.model ?? null,
  liveMessaging: liveMessaging(),
  inboundSms: liveMessaging() && webhookConfigured(),
  extensionZip: "/downloads/bodi-extension.zip",
  chromeAgent: interactiveProviders()[0]?.name ?? (aiConfigured() ? "nebius" : "rules"),
}); });
