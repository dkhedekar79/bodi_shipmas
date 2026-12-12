import { connection } from "next/server";
import { json, route, options } from "@/lib/http";
import { db } from "@/lib/db";
import { liveMessaging, messagingNumbers, webhookConfigured } from "@/lib/messaging";
import { getNebiusConfig } from "@/lib/nebius";
import { configuredWebPlanner } from "@/lib/web-planner";
import { interactiveProviders } from "@/lib/interactive-providers";

export const OPTIONS = options;

export const GET = route(async () => {
  await connection();
  const numbers = messagingNumbers();
  const planner = configuredWebPlanner();
  const hits = await db().lastWebhooks().catch(() => null);
  return json({
    database: db().kind,
    aiPlanner: planner,
    webPlanner: planner,
    chromeAgent: interactiveProviders()[0]?.name ?? (getNebiusConfig() ? "nebius" : "rules"),
    nebiusModel: getNebiusConfig()?.model ?? null,
    liveMessaging: liveMessaging(),
    inboundSms: liveMessaging() && webhookConfigured(),
    messagingChannels: { messages: !!numbers.messages, whatsapp: !!numbers.whatsapp },
    // null = database schema is out of date: re-run web/supabase/schema.sql.
    schemaUpToDate: hits !== null,
    lastWebhook: hits ? Object.fromEntries(hits.map(h => [h.channel, { at: h.received_at, result: h.result }])) : null,
    extensionZip: "/downloads/bodi-extension.zip",
  });
});
