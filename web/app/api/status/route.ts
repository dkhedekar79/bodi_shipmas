import { connection } from "next/server";
import { json, route, options } from "@/lib/http";
import { db } from "@/lib/db";
import { aiConfigured } from "@/lib/ai";
import { liveMessaging, messagingNumbers, webhookConfigured } from "@/lib/messaging";

export const OPTIONS = options;

export const GET = route(async () => {
  await connection();
  const numbers = messagingNumbers();
  return json({
  database: db().kind,
  aiPlanner: aiConfigured() ? "nebius" : "rules",
  liveMessaging: liveMessaging(),
  inboundSms: liveMessaging() && webhookConfigured(),
  messagingChannels: { messages: !!numbers.messages, whatsapp: !!numbers.whatsapp },
  extensionZip: "/downloads/bodi-extension.zip",
}); });
