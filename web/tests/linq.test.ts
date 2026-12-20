import { createHmac, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as webhook } from "@/app/api/webhooks/linq/route";
import { POST as whatsappWebhook } from "@/app/api/webhooks/whatsapp/route";
import { POST as createInvite } from "@/app/api/phone/invite/route";
import { POST as agentStep } from "@/app/api/agent/route";
import { POST as agentReply } from "@/app/api/agent/reply/route";
import { POST as acknowledge } from "@/app/api/commands/ack/route";
import { GET as pollCommands } from "@/app/api/commands/route";
import { POST as postEvent } from "@/app/api/events/route";
import { sha256 } from "@/lib/auth";
import { completeConnectorOAuth, connectorConfig } from "@/lib/connector-oauth";
import { DRIVE_MIME, finishDriveOAuth, requireDriveConfig } from "@/lib/google-drive";
import { WELCOME } from "@/lib/inbound-messaging";
import { db } from "@/lib/db";

const signingKey = Buffer.alloc(32, 1);
const phone = "+447700900123";
const bodiLine = "+15550101234";
const chatId = randomUUID();
const transcript: { url: string; text: string; key: string }[] = [];
const prompts: Record<string, unknown>[] = [];
const typing: { url: string; body: unknown }[] = [];
let providerStatus: number;
let chatLine: string;
let aiAnswer: unknown;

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

async function pairFixture(linked = true, online = true, userId?: string) {
  const webToken = `bw_${randomUUID()}`;
  const s = await db().createSession({
    web_token_hash: sha256(webToken), user_id: userId, task: "Current task", duration: 25, status: "active",
    started_at: new Date().toISOString(), ends_at: new Date(Date.now() + 1500_000).toISOString(),
    expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
    pairing_hash: null, pairing_expires_at: null, pairing_used_at: null,
  });
  await db().revokePhoneElsewhere(phone, "", new Date().toISOString());
  const linkedAt = new Date(Date.now() - 1000).toISOString();
  if (linked) await db().insertConnection({ session_id: s.id, device: "phone", phone_e164: phone, verified_at: linkedAt, consent_at: linkedAt });
  const token = `be_${randomUUID()}`;
  await db().insertConnection({ session_id: s.id, device: "extension", token_hash: sha256(token), last_seen_at: online ? linkedAt : null });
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
    ack: (id: string) => acknowledge(new Request("https://bodi-shipmas.vercel.app/api/commands/ack", {
      method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ id, status: "executed" }),
    })),
    askAgent: (goal: string, commandId: string, steps: unknown[] = []) => agentStep(new Request("https://bodi-shipmas.vercel.app/api/agent", {
      method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ goal, commandId, source: "sms", steps, previousEngine: steps.length ? "groq" : "rules" }),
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
  vi.stubEnv("ELEVENLABS_API_KEY", "");
  vi.stubEnv("NEBIUS_API_KEY", "");
  vi.stubEnv("NEBIUS_MODEL_ID", "");
  vi.stubEnv("MS_INGEST_KEY", "");
  vi.stubEnv("SUPABASE_URL", "");
  providerStatus = 201;
  aiAnswer = null;
  chatLine = bodiLine;
  transcript.length = 0;
  prompts.length = 0;
  typing.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url, opts) => {
    if (url === `https://api.linqapp.com/api/partner/v3/chats/${chatId}`) {
      return Response.json({ is_group: false, handles: [{ handle: chatLine, is_me: true }, { handle: phone, is_me: false }] });
    }
    if (String(url).startsWith("https://api.elevenlabs.io/")) return new Response(null, { status: 401 });
    if (/\/chats\/[^/]+\/(?:typing|read)$/.test(String(url))) {
      typing.push({ url: String(url), body: opts.body ? JSON.parse(opts.body) : null });
      return new Response(null, { status: url.includes("whatsapp") ? 202 : 204 });
    }
    const body = JSON.parse(opts.body);
    if (url === "https://api.groq.com/openai/v1/chat/completions") {
      expect(body.model).toBe("openai/gpt-oss-20b");
      const prompt = JSON.parse(body.messages[1].content);
      prompts.push(prompt);
      const answer = aiAnswer ?? (prompt.previousActions
        ? { reply: "I opened a new document." }
        : prompt.message === "hi" ? { reply: "hey! how's the revision going?" }
        : { actions: [{ name: "new_document", args: { kind: "doc" } }] });
      return Response.json({ model: body.model, choices: [{ message: { content: JSON.stringify(answer) } }] });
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

describe("Linq to the Bodi Chrome agent", () => {
  it("routes a selected Google Drive file to the paired browser and withdraws pending requests on disconnect", async () => {
    vi.stubEnv("GOOGLE_DRIVE_CLIENT_ID", "fixture");
    vi.stubEnv("GOOGLE_DRIVE_CLIENT_SECRET", "fixture");
    vi.stubEnv("GOOGLE_DRIVE_REDIRECT_URI", "http://localhost:3000/api/integrations/google-drive/callback");
    vi.stubEnv("GOOGLE_DRIVE_PICKER_KEY", "fixture");
    vi.stubEnv("GOOGLE_DRIVE_PROJECT_NUMBER", "123");
    vi.stubEnv("GOOGLE_DRIVE_TOKEN_KEY", "a1".repeat(32));
    const messagingFetch = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "https://oauth2.googleapis.com/token") {
        return Response.json({ access_token: "access", refresh_token: "refresh", scope: "https://www.googleapis.com/auth/drive.file" });
      }
      if (String(input).startsWith("https://www.googleapis.com/drive/v3/files")) {
        return Response.json({ files: [{ id: "doc-1", name: "Biology Notes", mimeType: DRIVE_MIME.doc }] });
      }
      return messagingFetch(input, init);
    }));
    const user = await db().createUser({ name: null, terms_version: "test", terms_accepted_at: new Date().toISOString() });
    await finishDriveOAuth(requireDriveConfig(), user.id, "code", "verifier");
    const poll = await pairFixture(true, true, user.id);
    const inboundEvent = inbound("Open from Drive: Biology Notes and focus for 25 minutes");
    await receive(inboundEvent);
    await receive(inboundEvent);
    const commands = await poll();
    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatchObject({
      type: "open_drive_file", payload: { url: "https://docs.google.com/document/d/doc-1/edit", duration: 25 },
    });
    expect(prompts).toHaveLength(0);
    expect((await db().listEvents(poll.sessionId, 20)).find(e => e.type === "sms_received")?.data).not.toHaveProperty("said");
    await db().disconnectGoogleDrive(user.id);
    expect(await poll()).toEqual([]);
  });

  it("opens a linked Google Meet from a signed text and filters pending work after disconnect", async () => {
    vi.stubEnv("BODI_CONNECTOR_ORIGIN", "http://localhost:3000");
    vi.stubEnv("BODI_CONNECTOR_TOKEN_KEY", "b2".repeat(32));
    vi.stubEnv("GOOGLE_MEET_CLIENT_ID", "fixture");
    vi.stubEnv("GOOGLE_MEET_CLIENT_SECRET", "fixture");
    const messagingFetch = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "https://oauth2.googleapis.com/token") {
        return Response.json({ access_token: "access", refresh_token: "refresh", scope: "https://www.googleapis.com/auth/calendar.events.readonly", expires_in: 3600 });
      }
      if (String(input).startsWith("https://www.googleapis.com/calendar/v3/calendars/primary/events")) {
        return Response.json({ items: [{ summary: "Study group", hangoutLink: "https://meet.google.com/abc-defg-hij" }] });
      }
      return messagingFetch(input, init);
    }));
    const user = await db().createUser({ name: null, terms_version: "test", terms_accepted_at: new Date().toISOString() });
    await completeConnectorOAuth(connectorConfig("meet")!, user.id, "code", "verifier");
    const poll = await pairFixture(true, true, user.id);
    const event = inbound("Open from Meet: next");
    await receive(event);
    await receive(event);
    expect(await poll()).toMatchObject([{
      type: "open_connector_link", payload: { provider: "meet", url: "https://meet.google.com/abc-defg-hij" },
    }]);
    expect(prompts).toHaveLength(0);
    expect((await db().listEvents(poll.sessionId, 20)).find(row => row.type === "sms_received")?.data).not.toHaveProperty("said");
    await db().disconnectService(user.id, "meet");
    expect(await poll()).toEqual([]);
  });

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
    expect(typing).toEqual([{ url: `https://api.linqapp.com/api/partner/v3/chats/${chatId}/typing`, body: null }]); // shown before the AI answers
    expect(await commands()).toEqual([]);
    expect((await receive(inbound("Help me revise cell biology"))).status).toBe(200);
    expect(transcript).toHaveLength(1); // No provisional reply for a browser action.
    expect(await commands()).toMatchObject([{ type: "agent_task", source: "sms", payload: { text: "Help me revise cell biology" } }]);
    expect(prompts[1]).toMatchObject({ message: "Help me revise cell biology", task: "Current task" });
  });

  it("retries a failed reply with the same idempotency key without queuing twice", async () => {
    const commands = await pairFixture(true, false);
    const event = inbound("Plan a block to revise cell biology");
    providerStatus = 503;
    expect((await receive(event)).status).toBe(502);
    providerStatus = 201;
    expect((await receive(event)).status).toBe(200);
    expect(transcript[0].key).toBe(transcript[1].key);
    expect(await commands()).toHaveLength(1);
  });

  it("uses Groq for a natural reply when ElevenLabs rejects its key, even if the text contains a timer keyword", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "fixture");
    vi.stubEnv("ELEVENLABS_AGENT_ID", "agent_fixture");
    vi.stubEnv("BODI_AI_PROVIDER", "elevenlabs");
    const session = await pairFixture();
    const reply = "A break in a sentence can be marked with a dash.";
    aiAnswer = { reply };
    await receive(inbound("Please explain a break in a sentence"));
    expect(transcript.map(m => m.text)).toEqual([reply]);
    expect(await session()).toEqual([]);
    expect(vi.mocked(fetch).mock.calls.map(([url]) => new URL(String(url)).hostname))
      .toEqual(["api.linqapp.com", "api.elevenlabs.io", "api.groq.com", "api.linqapp.com"]); // typing…, AI, AI, reply
  });

  it("reports a model outage for chat and still handles a direct Chrome command", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    const session = await pairFixture();
    await receive(inbound("How do I plan my week?"));
    expect(transcript[0].text).toContain("couldn’t reach my AI");
    expect(await session()).toEqual([]);
    const goal = "What tabs are open?";
    await receive(inbound(goal));
    const [cmd] = await session();
    const first = await (await session.askAgent(goal, cmd.id)).json();
    expect(first).toMatchObject({ engine: "rules", actions: [{ name: "list_tabs" }] });
    const result = await session.askAgent(goal, cmd.id, [
      { ...first.actions[0], result: { ok: true, tabs: [{ id: 8, title: "Essay notes" }] } },
    ]);
    expect((await result.json()).reply).toContain("Essay notes");
  });

  it("sends the model's timer response once and only after Chrome acknowledges it", async () => {
    vi.stubEnv("LINQ_PHONE_NUMBER", bodiLine);
    const session = await pairFixture(false);
    await receive(inbound("CONNECT " + await session.invite()));
    const reply = "Take five. I'll keep your place.";
    aiAnswer = { reply, control: { type: "break", minutes: 5 } };
    const msg = inbound("Can I pause for five?");
    await receive(msg);
    await receive(msg);
    const commands = await session();
    expect(commands).toMatchObject([{ type: "start_break", payload: { duration: 5 } }]);
    expect(transcript).toHaveLength(1);
    await session.ack(commands[0].id);
    await session.ack(commands[0].id);
    expect(transcript.map(m => m.text)).toEqual([WELCOME, reply]);
  });

  it("prevents pending commands from running after the phone disconnects", async () => {
    const session = await pairFixture();
    const goal = "Open Docs";
    await receive(inbound(goal));
    const [cmd] = await session();
    typing.length = 0;
    await receive(inbound("STOP"));
    expect(typing).toEqual([]); // no "typing…" for an opt-out
    expect(await session()).toEqual([]);
    expect((await session.askAgent(goal, cmd.id)).status).toBe(409);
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

  it("lists each signed sender once in phone_users, linked or not, without message content", async () => {
    await pairFixture();
    const stranger = inbound("Help me revise");
    stranger.data.sender_handle.handle = "+447700900998";
    await receive(stranger);
    await receive(inbound("hi"));
    await receive(inbound("hi again"));
    const users = (db() as unknown as { phoneUsers: Map<string, Record<string, unknown>> }).phoneUsers;
    expect(users.get("+447700900998")).toMatchObject({ sender: "+447700900998", channel: "messages" });
    expect(users.get(phone)).toMatchObject({ sender: phone, channel: "messages" });
    expect(Object.keys(users.get(phone)!).sort()).toEqual(["channel", "first_seen_at", "last_message_at", "sender"]);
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
    // WhatsApp marks the text read and shows "typing…" while the request goes to Chrome.
    expect(typing).toEqual([{ url: "https://whatsapp.messages.api.linqapp.com/v1/chats/chat_test/read", body: { typing: true } }]);
    // CONNECT gets the welcome series (4 texts), then the request is answered.
    expect(transcript.map(m => m.text)).toEqual([WELCOME]);
    expect(await session()).toMatchObject([{ type: "agent_task", source: "sms" }]);
  });

  it("pairs a signed Linq sandbox CONNECT without a destination line", async () => {
    vi.stubEnv("LINQ_WHATSAPP_API_KEY", "fixture-wa-key");
    vi.stubEnv("LINQ_WHATSAPP_WEBHOOK_SECRET", `whsec_${signingKey.toString("base64")}`);
    vi.stubEnv("LINQ_WHATSAPP_NUMBER", bodiLine);
    const session = await pairFixture(false);
    const code = await session.invite();
    const deliverConnect = (from?: string, key = signingKey) => {
      const id = `evt_${randomUUID()}`;
      return deliver(whatsappWebhook, {
        id, type: "message.received", data: {
          chat_id: "chat_test", customer: "15550101236", customer_kind: "phone_number",
          message: {
            id: `msg_${randomUUID()}`, chat_id: "chat_test", direction: "inbound", from,
            parts: [{ type: "text", body: `CONNECT ${code}` }],
          },
        },
      }, id, key);
    };

    expect(await (await deliverConnect()).json()).toMatchObject({ ignored: "other_line" });
    vi.stubEnv("LINQ_WHATSAPP_API_KEY", "sk_sbx_fixture");
    expect((await deliverConnect(undefined, Buffer.alloc(32, 3))).status).toBe(401);
    expect(await (await deliverConnect("+15550101235")).json()).toMatchObject({ ignored: "other_line" });
    expect(transcript).toEqual([]);
    expect(await (await deliverConnect()).json()).toMatchObject({ connected: true });
    expect(transcript.map(message => message.text)).toEqual([WELCOME]);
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
    const first = await (await session.askAgent(goal, command.id)).json();
    expect(first).toMatchObject({ engine: "groq", actions: [{ name: "new_document", args: { kind: "doc" } }] });
    expect(prompts).toHaveLength(1);
    expect(transcript.map(m => m.text)).toEqual([WELCOME]);
    const result = await session.askAgent(goal, command.id, [
      { ...first.actions[0], result: { ok: true, summary: "Opened Google Docs." } },
    ]);
    expect(result.status).toBe(200);
    const turn = await result.json();
    expect(turn).toMatchObject({ done: true, reply: "I opened a new document.", engine: "groq", simulated: false });
    expect((await session.reportReply(command.id, turn.reply)).status).toBe(200);
    expect(await (await session.reportReply(command.id, turn.reply)).json()).toMatchObject({ duplicate: true });
    expect((await session.ack(command.id)).status).toBe(200);
    expect(transcript.map(m => m.text)).toEqual([WELCOME, turn.reply]);
    expect(await session()).toEqual([]);
    aiAnswer = { actions: [{ name: "list_tabs", args: {} }] };
    await receive(inbound("Pin that one"));
    expect(prompts.at(-1)?.conversation).toEqual([{ from: "them", text: goal }, { from: "bodi", text: turn.reply }]);
  });
});
