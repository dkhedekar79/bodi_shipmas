import { createHmac, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as webhook } from "@/app/api/webhooks/linq/route";
import { GET as pollCommands } from "@/app/api/commands/route";
import { sha256 } from "@/lib/auth";
import { db } from "@/lib/db";

const signingKey = Buffer.alloc(32, 1);
const phone = "+447700900123";
const chatId = randomUUID();
const transcript: { url: string; text: string; key: string }[] = [];
const prompts: Record<string, unknown>[] = [];
let providerStatus: number;

function inbound(text: string) {
  return {
    api_version: "v3", webhook_version: "2026-02-03", event_type: "message.received", event_id: randomUUID(),
    data: {
      id: randomUUID(), direction: "inbound", chat: { id: chatId, is_group: false },
      sender_handle: { handle: phone }, parts: [{ type: "text", value: text }],
    },
  };
}

function receive(event: ReturnType<typeof inbound>, key = signingKey) {
  const body = JSON.stringify(event);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", key).update(`${event.event_id}.${timestamp}.${body}`).digest("base64");
  return webhook(new Request("https://usebodi.vercel.app/api/webhooks/linq", {
    method: "POST", body, headers: {
      "webhook-id": event.event_id, "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}`,
    },
  }));
}

async function pairFixture() {
  const s = await db().createSession({
    web_token_hash: randomUUID(), task: "Current task", duration: 25, status: "active",
    started_at: new Date().toISOString(), ends_at: new Date(Date.now() + 1500_000).toISOString(),
    expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
    pairing_hash: null, pairing_expires_at: null, pairing_used_at: null,
  });
  await db().revokePhoneElsewhere(phone, "", new Date().toISOString());
  const linkedAt = new Date(Date.now() - 1000).toISOString();
  await db().insertConnection({ session_id: s.id, device: "phone", phone_e164: phone, verified_at: linkedAt, consent_at: linkedAt });
  const token = `be_${randomUUID()}`;
  await db().insertConnection({ session_id: s.id, device: "extension", token_hash: sha256(token) });
  return async () => {
    const response = await pollCommands(new Request("https://usebodi.vercel.app/api/commands", {
      headers: { authorization: `Bearer ${token}` },
    }));
    expect(response.status).toBe(200);
    return (await response.json()).commands;
  };
}

beforeEach(() => {
  vi.stubEnv("LIVE_MESSAGING", "true");
  vi.stubEnv("LINQ_API_KEY", "fixture-linq");
  vi.stubEnv("LINQ_WEBHOOK_SECRET", `whsec_${signingKey.toString("base64")}`);
  vi.stubEnv("NEBIUS_API_KEY", "fixture-nebius");
  vi.stubEnv("NEBIUS_MODEL_ID", "");
  vi.stubEnv("SUPABASE_URL", "");
  providerStatus = 201;
  transcript.length = 0;
  prompts.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url, opts) => {
    const body = JSON.parse(opts.body);
    if (url === "https://api.tokenfactory.nebius.com/v1/chat/completions") {
      expect(body.model).toBe("zai-org/GLM-5.4");
      const prompt = JSON.parse(body.messages[1].content);
      prompts.push(prompt);
      return Response.json({ model: body.model, choices: [{ message: { content: JSON.stringify({
        type: "setup_workspace", payload: {
          task: "Cell biology revision", duration: prompt.message.includes("20") ? 20 : 30,
          urls: ["https://docs.new"], outline: ["Draw and label a cell", "Test yourself on organelles"],
        },
      }) } }] });
    }
    expect(url).toBe(`https://api.linqapp.com/api/partner/v3/chats/${chatId}/messages`);
    transcript.push({ url, text: body.message.parts[0].value, key: body.message.idempotency_key });
    return Response.json({}, { status: providerStatus });
  }));
});

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("Linq to Nebius to Chrome", () => {
  it("texts a revision draft, updates it and queues a single command only after READY", async () => {
    const commands = await pairFixture();
    expect((await receive(inbound("Help me revise cell biology"))).status).toBe(200);
    expect(transcript[0].text).toContain("Draw and label a cell");
    expect(transcript[0].text).toContain("Reply READY");
    expect(await commands()).toEqual([]);

    expect((await receive(inbound("Make it 20 minutes"))).status).toBe(200);
    expect(prompts[1].previousPlan).toMatchObject({ payload: { duration: 30 } });
    expect(transcript[1].text).toContain("20 min");
    const readyEvent = inbound("READY");
    expect((await receive(readyEvent)).status).toBe(200);
    expect((await (await receive(readyEvent)).json()).duplicate).toBe(true);
    expect((await receive(inbound("READY"))).status).toBe(200);
    expect(await commands()).toMatchObject([
      { type: "setup_workspace", source: "sms", status: "pending", payload: { duration: 20 } },
    ]);
    expect(prompts).toHaveLength(2);
    expect(transcript).toHaveLength(4);
  });

  it("retries a failed reply with the same idempotency key and saved draft", async () => {
    const commands = await pairFixture();
    const event = inbound("Plan a block to revise cell biology");
    providerStatus = 503;
    expect((await receive(event)).status).toBe(502);
    providerStatus = 201;
    expect((await receive(event)).status).toBe(200);
    expect(transcript[0]).toEqual(transcript[1]);
    expect(prompts).toHaveLength(1);
    expect(await commands()).toEqual([]);
  });

  it("leaves invalid signatures, groups and unknown senders outside the planner", async () => {
    await pairFixture();
    const event = inbound("Help me revise");
    expect((await receive(event, Buffer.alloc(32, 2))).status).toBe(401);
    event.data.chat.is_group = true;
    expect((await (await receive(event)).json()).ignored).toBe(true);
    event.data.chat.is_group = false;
    event.data.sender_handle.handle = "+447700900999";
    expect((await (await receive(event)).json()).ignored).toBe("unverified_sender");
    expect(prompts).toEqual([]);
    expect(transcript).toEqual([]);
  });
});
