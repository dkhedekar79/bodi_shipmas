import { createHmac } from "crypto";
import { describe, expect, it } from "vitest";
import { verifyWebhook, webhookFailureReason } from "@/lib/messaging";

const body = JSON.stringify({ event_type: "message.received" });
const keyBytes = Buffer.alloc(32, 7);
const whsec = `whsec_${keyBytes.toString("base64")}`;
const now = () => String(Math.floor(Date.now() / 1000));
const mac = (key: Buffer | string, content: string) => createHmac("sha256", key).update(content).digest();

describe("Linq webhook signatures", () => {
  it("accepts Standard Webhooks signatures", () => {
    const ts = now();
    const sig = mac(keyBytes, `msg_1.${ts}.${body}`).toString("base64");
    expect(verifyWebhook(body, new Headers({ "webhook-id": "msg_1", "webhook-timestamp": ts, "webhook-signature": `v1,${sig}` }), whsec)).toBe(true);
  });

  it("accepts legacy X-Webhook headers with a hex digest over timestamp.body", () => {
    const ts = now();
    const sig = mac(keyBytes, `${ts}.${body}`).toString("hex");
    expect(verifyWebhook(body, new Headers({ "x-webhook-timestamp": ts, "x-webhook-signature": `sha256=${sig}` }), whsec)).toBe(true);
  });

  it("accepts a raw-text secret, millisecond timestamps and the second of two secrets", () => {
    const ts = String(Date.now());
    const sig = mac("plain-secret", `msg_2.${ts}.${body}`).toString("base64");
    const headers = new Headers({ "webhook-id": "msg_2", "webhook-timestamp": ts, "webhook-signature": `v1,${sig}` });
    expect(verifyWebhook(body, headers, ` "old-secret", plain-secret `)).toBe(true);
  });

  it("rejects a wrong secret, a changed body and a stale timestamp", () => {
    const ts = now();
    const sig = mac(keyBytes, `msg_3.${ts}.${body}`).toString("base64");
    const headers = new Headers({ "webhook-id": "msg_3", "webhook-timestamp": ts, "webhook-signature": `v1,${sig}` });
    expect(verifyWebhook(body, headers, `whsec_${Buffer.alloc(32, 8).toString("base64")}`)).toBe(false);
    expect(verifyWebhook(body + " ", headers, whsec)).toBe(false);
    expect(webhookFailureReason(headers, whsec)).toBe("mismatch");
    const stale = String(Math.floor(Date.now() / 1000) - 3600);
    expect(verifyWebhook(body, new Headers({ "webhook-id": "msg_3", "webhook-timestamp": stale, "webhook-signature": `v1,${sig}` }), whsec)).toBe(false);
    expect(webhookFailureReason(new Headers({ "webhook-timestamp": stale, "webhook-signature": "x" }), whsec)).toBe("timestamp_out_of_range");
    expect(webhookFailureReason(new Headers(), "")).toBe("no_secret");
  });
});
