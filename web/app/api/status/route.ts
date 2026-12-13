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
    // null = database schema is out of date: re-run web/supabase/schema.sql (or web/postgres/schema.sql).
    schemaUpToDate: hits !== null,
    lastWebhook: hits ? Object.fromEntries(hits.filter(h => !h.channel.startsWith("ai:")).map(h => [h.channel, { at: h.received_at, result: h.result }])) : null,
    // Last AI call per flow: "elevenlabs:ok", or the provider and why it failed (then the rules answered).
    lastAi: hits ? Object.fromEntries(hits.filter(h => h.channel.startsWith("ai:")).map(h => [h.channel.slice(3), { at: h.received_at, result: h.result }])) : null,
    // Presence only, never values.
    config: {
      linqApiKey: !!process.env.LINQ_API_KEY,
      linqWebhookSecret: !!process.env.LINQ_WEBHOOK_SECRET,
      linqWebhookSecretFormat: process.env.LINQ_WEBHOOK_SECRET ? (process.env.LINQ_WEBHOOK_SECRET.startsWith("whsec_") ? "whsec" : "other") : null,
      linqPhoneNumber: !!process.env.LINQ_PHONE_NUMBER,
      liveMessagingFlag: process.env.LIVE_MESSAGING === "true",
      msIngestKey: !!process.env.MS_INGEST_KEY?.trim(),
      elevenLabsApiKey: !!process.env.ELEVENLABS_API_KEY,
      elevenLabsAgentId: !!process.env.ELEVENLABS_AGENT_ID,
    },
    extensionZip: "/downloads/bodi-extension.zip",
  });
});
