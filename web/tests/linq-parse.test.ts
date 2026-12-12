// Linq message.received parsing (webhook_version 2026-02-03 example from docs.linqapp.com) and its variants.
import { describe, it, expect } from "vitest";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { parseInbound, linqEventType } from "@/lib/messaging";

const doc = () => ({
  api_version: "v3", webhook_version: "2026-02-03", event_type: "message.received",
  event_id: "2915e81c-5068-4796-ace2-21d2c94ad298", created_at: "2026-02-05T19:31:13.736444093Z", trace_id: "8af9171a45022df2eb74ba4e4c83be0f", partner_id: "p",
  data: {
    chat: { id: "8f392755-6865-4b18-880a-227f9d8b458f", is_group: false, owner_handle: { handle: "+12025551234", is_me: true } },
    id: "89e3566e-1d13-49e5-a8ee-48490d5bfeb7", direction: "inbound",
    sender_handle: { handle: "+12025559876", is_me: false }, parts: [{ type: "text", value: "give me a 5 minute break" }], service: "iMessage",
  },
});

describe("Linq inbound parsing", () => {
  it("reads the documented 2026-02-03 payload", () => {
    expect(parseInbound(doc())).toMatchObject({ address: "+12025559876", recipient: "+12025551234", text: "give me a 5 minute break", messageId: "89e3566e-1d13-49e5-a8ee-48490d5bfeb7" });
  });
  it("tolerates wrapped envelopes, missing direction/is_group/api_version and non-UUID ids", () => {
    const e = doc() as any;
    delete e.data.direction; delete e.data.chat.is_group; delete e.api_version; delete e.webhook_version;
    e.data.id = "msg_01HXYZ"; e.data.chat.id = "chat_01HXYZ";
    expect(parseInbound({ event: e })?.text).toBe("give me a 5 minute break");
    expect(parseInbound([e])?.messageId).toBe("msg_01HXYZ");
  });
  it("still ignores our own outbound messages and groups", () => {
    const out = doc() as any; out.data.direction = "outbound";
    const group = doc() as any; group.data.chat.is_group = true;
    const mine = doc() as any; mine.data.sender_handle.is_me = true;
    expect([out, group, mine].map(parseInbound)).toEqual([null, null, null]);
  });
  it("names the event type of other deliveries", () => {
    expect(linqEventType({ ...doc(), event_type: "message.delivered" })).toBe("message.delivered");
    expect(linqEventType({ type: "message.read" })).toBe("message.read");
    expect(linqEventType({ payload: { event_type: "chat.typing_indicator.started" } })).toBe("chat.typing_indicator.started");
  });
});
