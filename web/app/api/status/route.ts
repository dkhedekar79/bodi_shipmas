import { connection } from "next/server";
import { json, route, options } from "@/lib/http";
import { db } from "@/lib/db";
import { liveMessaging, messagingNumbers, webhookConfigured } from "@/lib/messaging";
import { getNebiusConfig } from "@/lib/nebius";
import { configuredWebPlanner } from "@/lib/web-planner";

export const OPTIONS = options;

export const GET = route(async () => {
  await connection();
  const numbers = messagingNumbers();
  const planner = configuredWebPlanner();
  return json({
    database: db().kind,
    aiPlanner: planner,
    webPlanner: planner,
    nebiusModel: getNebiusConfig()?.model ?? null,
    liveMessaging: liveMessaging(),
    inboundSms: liveMessaging() && webhookConfigured(),
    messagingChannels: { messages: !!numbers.messages, whatsapp: !!numbers.whatsapp },
    extensionZip: "/downloads/bodi-extension.zip",
  });
});
