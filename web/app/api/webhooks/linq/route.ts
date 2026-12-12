import { channelWebhook } from "@/lib/inbound-messaging";

export const maxDuration = 30;
export const POST = channelWebhook("messages");
