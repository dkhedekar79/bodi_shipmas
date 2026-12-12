import { connection } from "next/server";
import { json, route, options } from "@/lib/http";
import { db } from "@/lib/db";
import { aiConfigured } from "@/lib/ai";
import { liveMessaging, webhookConfigured } from "@/lib/messaging";

export const OPTIONS = options;

export const GET = route(async () => { await connection(); return json({
  database: db().kind,
  aiPlanner: aiConfigured() ? "nebius" : "rules",
  liveMessaging: liveMessaging(),
  inboundSms: liveMessaging() && webhookConfigured(),
  extensionZip: "/downloads/bodi-extension.zip",
}); });
