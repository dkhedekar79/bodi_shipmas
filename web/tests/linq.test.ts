import { createHmac, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as webhook } from "@/app/api/webhooks/linq/route";
import { POST as whatsappWebhook } from "@/app/api/webhooks/whatsapp/route";
import { POST as createInvite } from "@/app/api/phone/invite/route";
import { POST as agentStep } from "@/app/api/agent/route";
import { POST as agentReply } from "@/app/api/agent/reply/route";
import { GET as pollCommands } from "@/app/api/commands/route";
import { POST as postEvent } from "@/app/api/events/route";
import { sha256 } from "@/lib/auth";
import { ONBOARDING } from "@/lib/inbound-messaging";
import { db } from "@/lib/db";

const signingKey = Buffer.alloc(32, 1);
const phone = "+447700900123";
const bodiLine = "+15550101234";
const chatId = randomUUID();
const transcript: { url: string; text: string; key: string }[] = [];
const prompts: Record<string, unknown>[] = [];
let providerStatus: number;
let chatLine: string;

function inbound(text: string) {
  return {
    api_version: "v3", webhook_version: "2026-02-03", event_type: "message.received", event_id: randomUUID(),
    data: {
      id: randomUUID(), direction: "inbound", chat: { id: chatId, is_group: false, owner_handle: { handle: bodiLine } },
      sender_handle: { handle: phone }, parts: [{ type: "text", value: text }],
    },
  };
}

function receive(event: ReturnType<typeof inbound>, key = signingKey) {
  return deliver(webhook, event, event.event_id, key);
}

function deliver(handler: typeof webhook, event: unknown, id: string, key = signingKey) {
  const body = JSON.stringify(event);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
  return handler(new Request("https://bodi-shipmas.vercel.app/api/webhooks/linq", {
    method: "POST", body, headers: {
      "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}`,
    },
  }));
}

async function pairFixture(linked = true) {
  const webToken = `bw_${randomUUID()}`;
  const s = await db().createSession({
    web_token_hash: sha256(webToken), task: "Current task", duration: 25, status: "active",
    started_at: new Date().toISOString(), ends_at: new Date(Date.now() + 1500_000).toISOString(),
    expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
    pairing_hash: null, pairing_expires_at: null, pairing_used_at: null,
  });
  await db().revokePhoneElsewhere(phone, "", new Date().toISOString());
  const linkedAt = new Date(Date.now() - 1000).toISOString();
  if (linked) await db().insertConnection({ session_id: s.id, device: "phone", phone_e164: phone, verified_at: linkedAt, consent_at: linkedAt });
  const token = `be_${randomUUID()}`;
  await db().insertConnection({ session_id: s.id, device: "extension", token_hash: sha256(token) });
  const poll = async () => {
    const response = await pollCommands(new Request("https://bodi-shipmas.vercel.app/api/commands", {
      headers: { authorization: `Bearer ${token}` },
    }));
    expect(response.status).toBe(200);
    return (await response.json()).commands;
  };
  return Object.assign(poll, {
    sessionId: s.id,
    visionEvent: (type: string) => postEvent(new Request("https://bodi-shipmas.vercel.app/api/events", {
      method: "POST", headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ eventId: randomUUID(), type, occurredAt: new Date().toISOString(), data: { confidence: 0.75, duration: 8 } }),
    })),
    askAgent: (goal: string) => agentStep(new Request("https://bodi-shipmas.vercel.app/api/agent", {
      method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ goal, steps: [] }),
    })),
    reportReply: (commandId: string, reply: string) => agentReply(new Request("https://bodi-shipmas.vercel.app/api/agent/reply", {
      method: "POST", headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ commandId, reply, source: "sms", engine: "groq" }),
    })),
    invite: async (fromExtension = false) => {
      const response = await createInvite(new Request("https://bodi-shipmas.vercel.app/api/phone/invite", {
        method: "POST", headers: { authorization: `Bearer ${fromExtension ? token : webToken}` },
      }));
      expect(response.status).toBe(200);
      return (await response.json()).code as string;
    },
  });
}

beforeEach(() => {
  vi.stubEnv("LIVE_MESSAGING", "true");
  vi.stubEnv("LINQ_API_KEY", "fixture-linq");
  vi.stubEnv("LINQ_WEBHOOK_SECRET", `whsec_${signingKey.toString("base64")}`);
  vi.stubEnv("LINQ_PHONE_NUMBER", "");
  vi.stubEnv("PREVERIFIED_PHONES", "");
  vi.stubEnv("GROQ_API_KEY", "fixture-groq");
  vi.stubEnv("NEBIUS_API_KEY", "");
  vi.stubEnv("NEBIUS_MODEL_ID", "");
  vi.stubEnv("MS_INGEST_KEY", "");
  vi.stubEnv("SUPABASE_URL", "");
  providerStatus = 201;
  chatLine = bodiLine;
  transcript.length = 0;
  prompts.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url, opts) => {
    if (url === `https://api.linqapp.com/api/partner/v3/chats/${chatId}`) {
      return Response.json({ is_group: false, handles: [{ handle: chatLine, is_me: true }, { handle: phone, is_me: false }] });
    }
    const body = JSON.parse(opts.body);
    if (url === "https://api.groq.com/openai/v1/chat/completions") {
      expect(body.model).toBe("openai/gpt-oss-20b");
      if (body.tools) {
        expect(body.parallel_tool_calls).toBeUndefined();
        return Response.json({ model: body.model, choices: [{ message: { content: "I opened a new document." } }] });
      }
      const prompt = JSON.parse(body.messages[1].content);
      prompts.push(prompt);
      if (String(body.messages[0].content).startsWith("You are Bodi, texting")) {
        const casual = /^(hi|hey|thanks)/i.test(prompt.message);
        return Response.json({ model: body.model, choices: [{ message: { content: JSON.stringify(casual
          ? { act: false, reply: "hey! how's the revision going?" }
          : { act: true, reply: "on it, setting up cell bio for you 🧬" }) } }] });
      }
      return Response.json({ model: body.model, choices: [{ message: { content: JSON.stringify({
        type: "setup_workspace", payload: {
          task: "Cell biology revision", duration: prompt.message.includes("20") ? 20 : 30,
          urls: ["https://docs.new"], outline: ["Draw and label a cell", "Test yourself on organelles"],
        },
      }) } }] });
    }
    if (String(url).startsWith("https://whatsapp.messages.api.linqapp.com/")) {
      expect(url).toBe("https://whatsapp.messages.api.linqapp.com/v1/chats/chat_test/messages");
      transcript.push({ url, text: body.parts[0].body, key: opts.headers["Idempotency-Key"] });
    } else {
      expect(url).toBe(`https://api.linqapp.com/api/partner/v3/chats/${chatId}/messages`);
      transcript.push({ url, text: body.message.parts[0].value, key: body.message.idempotency_key });
    }
    return Response.json({}, { status: providerStatus });
  }));
});

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("Linq to Nebius to Chrome", () => {
  it.each([
    ["attention_drift", /Current task/],
    ["phone_detected", /Current task/],
  ])("sends a verified phone a check-in for %s and rate-limits repeat nudges", async (type, text) => {
    vi.stubEnv("LINQ_PHONE_NUMBER", bodiLine);
    const session = await pairFixture(false);
    const code = await session.invite(true);
    expect((await receive(inbound(`CONNECT ${code}`))).status).toBe(200);
    transcript.length = 0;
    expect((await session.visionEvent(type)).status).toBe(200);
    expect((await session.visionEvent(type)).status).toBe(200);
    expect(transcript).toHaveLength(1);
    expect(transcript[0].text).toMatch(text);
  });

  it("chats like a friend and sends real requests straight to Chrome", async () => {
    const commands = await pairFixture();
    expect((await receive(inbound("hi"))).status).toBe(200);
    expect(transcript[0].text).toBe("hey! how's the revision going?");
    expect(await commands()).toEqual([]);
    expect((await receive(inbound("Help me revise cell biology"))).status).toBe(200);
    expect(transcript[1].text).toBe("on it, setting up cell bio for you 🧬");
    expect(await commands()).toMatchObject([{ type: "agent_task", source: "sms", payload: { text: "Help me revise cell biology" } }]);
    expect(prompts[1]).toMatchObject({ message: "Help me revise cell biology", task: "Current task" });
  });

  it("retries a failed reply with the same idempotency key without queuing twice", async () => {
    const commands = await pairFixture();
    const event = inbound("Plan a block to revise cell biology");
    providerStatus = 503;
    expect((await receive(event)).status).toBe(502);
    providerStatus = 201;
    expect((await receive(event)).status).toBe(200);
    expect(transcript[0].key).toBe(transcript[1].key);
    expect(await commands()).toHaveLength(1);
  });

  it("leaves invalid signatures, groups and unknown senders outside the planner", async () => {
    await pairFixture();
    const event = inbound("Help me revise");
    expect((await receive(event, Buffer.alloc(32, 2))).status).toBe(401);
    event.data.chat.is_group = true;
    expect((await (await receive(event)).json()).ignored).toBe("unsupported_message");
    event.data.chat.is_group = false;
    event.data.sender_handle.handle = "+447700900999";
    expect((await (await receive(event)).json()).ignored).toBe("unverified_sender");
    expect(prompts).toEqual([]);
    expect(transcript).toHaveLength(1);
    expect(JSON.stringify(transcript[0])).toContain("isn’t linked to a Bodi session");
  });

  it("links an Apple Messages sender to the QR session once and invalidates a replaced code", async () => {
    vi.stubEnv("LINQ_PHONE_NUMBER", bodiLine);
    const session = await pairFixture(false);
    const oldCode = await session.invite();
    const code = await session.invite(true);
    expect((await (await receive(inbound(`CONNECT ${oldCode}`))).json()).ignored).toBe("invalid_invite");
    const claim = inbound(`CONNECT ${code}`);
    expect((await (await receive(claim)).json()).connected).toBe(true);
    expect((await (await receive(claim)).json()).connected).toBe(true);
    const secondSender = inbound(`CONNECT ${code}`);
    secondSender.data.sender_handle.handle = "+447700900815";
    expect((await (await receive(secondSender)).json()).ignored).toBe("invalid_invite");
    expect((await db().activePhoneByAddress("messages", phone))?.session_id).toBe(session.sessionId);
    expect(transcript.filter(reply => reply.text.includes("connected to Bodi"))).toHaveLength(1);
    expect(transcript.filter(reply => reply.text.includes("fresh QR"))).toHaveLength(2);
  });

  it("links the phone from the older Linq v3 webhook envelope", async () => {
    vi.stubEnv("LINQ_PHONE_NUMBER", bodiLine);
    const session = await pairFixture(false);
    const fresh = inbound(`CONNECT ${await session.invite()}`);
    const event = {
      ...fresh,
      webhook_version: "2025-01-01",
      data: {
        chat_id: chatId, is_group: false, is_from_me: false,
        from: phone, recipient_handle: { handle: bodiLine },
        message: { id: fresh.data.id, parts: fresh.data.parts },
      },
    };
    const response = await deliver(webhook, event, event.event_id);
    expect(await response.json()).toMatchObject({ connected: true });
    expect(transcript[0].text).toContain("connected to Bodi");
  });

  it("uses Linq's chat record when the webhook omits the Bodi line", async () => {
    vi.stubEnv("LINQ_PHONE_NUMBER", bodiLine);
    const session = await pairFixture(false);
    const code = await session.invite();
    const fresh = inbound(`CONNECT ${code}`);
    const event = { ...fresh, data: { ...fresh.data, chat: { ...fresh.data.chat, owner_handle: null } } };
    chatLine = "+15550101235";
    expect(await (await deliver(webhook, event, event.event_id)).json()).toMatchObject({ ignored: "other_line" });
    expect(transcript).toEqual([]);
    chatLine = bodiLine;
    expect(await (await deliver(webhook, event, event.event_id)).json()).toMatchObject({ connected: true });
    expect(transcript[0].text).toContain("connected to Bodi");
  });

  it("links WhatsApp using its signed customer identity and sends the plan back in that chat", async () => {
    const waKey = Buffer.alloc(32, 3);
    vi.stubEnv("LINQ_WHATSAPP_API_KEY", "fixture-wa-key");
    vi.stubEnv("LINQ_WHATSAPP_WEBHOOK_SECRET", `whsec_${waKey.toString("base64")}`);
    vi.stubEnv("LINQ_WHATSAPP_NUMBER", bodiLine);
    const session = await pairFixture(false);
    const code = await session.invite();
    const send = (text: string, key = waKey) => {
      const id = randomUUID();
      return deliver(whatsappWebhook, {
        id, type: "message.received", data: { chat_id: "chat_test", customer: "user_opaque",
          customer_kind: "username_identifier", message: {
            id: randomUUID(), chat_id: "chat_test", direction: "inbound", from: bodiLine, parts: [{ type: "text", body: text }],
          },
        },
      }, id, key);
    };
    expect((await send(`CONNECT ${code}`, signingKey)).status).toBe(401);
    expect((await (await send(`CONNECT ${code}`)).json()).connected).toBe(true);
    expect((await db().activePhoneByAddress("whatsapp", "user_opaque"))?.session_id).toBe(session.sessionId);
    expect((await send("Help me revise cell biology")).status).toBe(200);
    // CONNECT gets the welcome series (4 texts), then the request is answered.
    expect(transcript.slice(0, 4).map(m => m.text)).toEqual(ONBOARDING);
    expect(transcript[4]).toMatchObject({ text: "on it, setting up cell bio for you 🧬", key: expect.stringMatching(/^bodi-/) });
    expect(await session()).toMatchObject([{ type: "agent_task", source: "sms" }]);
  });

  it("runs a direct phone request through the Groq agent and texts its reply to the linked chat", async () => {
    vi.stubEnv("LINQ_PHONE_NUMBER", bodiLine);
    const session = await pairFixture(false);
    const code = await session.invite();
    const goal = "Open a new document";
    expect((await receive(inbound(`CONNECT ${code}`))).status).toBe(200);
    expect((await receive(inbound(goal))).status).toBe(200);
    const [command] = await session();
    expect(command).toMatchObject({ type: "agent_task", payload: { text: goal }, source: "sms" });
    const result = await session.askAgent(goal);
    expect(result.status).toBe(200);
    const turn = await result.json();
    expect(turn).toMatchObject({ done: true, reply: "I opened a new document.", engine: "groq", simulated: false });
    expect((await session.reportReply(command.id, turn.reply)).status).toBe(200);
    expect(transcript.at(-1)?.text).toBe(turn.reply);
  });
});
