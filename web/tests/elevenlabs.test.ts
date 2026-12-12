import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as plan } from "@/app/api/demo/plan/route";
import { POST as agent } from "@/app/api/agent/route";
import { POST as start } from "@/app/api/session/route";
import { POST as pair } from "@/app/api/pair/route";
import { POST as queueCommand } from "@/app/api/commands/route";
import { db } from "@/lib/db";

const signedUrl = "wss://api.elevenlabs.io/v1/convai/conversation?token=test-token";

function mockConversation(...replies: unknown[]) {
  const inputs: unknown[] = [];
  const closed = vi.fn();
  class MockSocket extends EventTarget {
    constructor(url: URL) {
      super();
      expect(url.href).toBe(signedUrl);
      queueMicrotask(() => this.dispatchEvent(new Event("open")));
    }
    send(raw: string) {
      const message = JSON.parse(raw);
      inputs.push(message);
      if (message.type === "conversation_initiation_client_data") {
        this.emit({ type: "conversation_initiation_metadata" });
      } else if (message.type === "user_message") {
        this.emit({ type: "agent_response", agent_response_event: { agent_response: JSON.stringify(replies.shift()) } });
      }
    }
    close() { closed(); }
    emit(event: unknown) {
      queueMicrotask(() => this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(event) })));
    }
  }
  const fetcher = vi.fn(async (_url: URL, _init?: RequestInit) => Response.json({ signed_url: signedUrl }));
  vi.stubGlobal("WebSocket", MockSocket);
  vi.stubGlobal("fetch", fetcher);
  return { inputs, fetcher, closed };
}

function post(route: string, body: unknown, token?: string) {
  return new Request(`https://bodi.test/api/${route}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  });
}

async function pairedSession() {
  const session = await start(post("session", { task: "History essay", duration: 25 }));
  expect(session.status).toBe(201);
  const { pairingCode, sessionId, token: webToken } = await session.json();
  const paired = await pair(post("pair", { pairingCode }));
  expect(paired.status).toBe(200);
  const { token } = await paired.json();
  return { sessionId, token, webToken };
}

describe("ElevenLabs provider", () => {
  beforeEach(() => {
    vi.stubEnv("ELEVENLABS_API_KEY", "test-elevenlabs");
    vi.stubEnv("ELEVENLABS_AGENT_ID", "agent_test_assistant");
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("NEBIUS_API_KEY", "");
    vi.stubEnv("SUPABASE_URL", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("returns a validated website plan and keeps the credential server-side", async () => {
    const mock = mockConversation({ type: "start_focus", payload: { task: "History essay", duration: 25 } });
    const response = await plan(post("demo/plan", { text: "Start my history essay for 25 minutes" }));
    expect(await response.json()).toMatchObject({ ok: true, engine: "elevenlabs", simulated: false, telemetry: { model: null, totalTokens: null } });
    const [url, init] = mock.fetcher.mock.calls[0];
    expect(url.href).toBe("https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=agent_test_assistant");
    expect(init?.headers).toEqual({ "xi-api-key": "test-elevenlabs" });
    expect(mock.inputs[0]).toMatchObject({ type: "conversation_initiation_client_data", conversation_config_override: { conversation: { text_only: true } } });
    expect(JSON.stringify(mock.inputs)).not.toContain("test-elevenlabs");
    expect(mock.closed).toHaveBeenCalledOnce();
  });

  it("runs a website command through Chrome tool validation and sends the next turn its results", async () => {
    const { webToken, token } = await pairedSession();
    const goal = "Close the YouTube tab";
    const queued = await queueCommand(post("commands", { type: "agent_task", payload: { text: goal } }, webToken));
    expect(queued.status).toBe(201);
    const command = await queued.json();
    const mock = mockConversation(
      { actions: [{ name: "list_tabs", args: {} }] },
      { actions: [{ name: "close_tabs", args: { tabIds: [2] } }] },
      { reply: "Closed the YouTube tab." },
    );
    const step = async (steps: unknown[]) => {
      const response = await agent(post("agent", { goal, commandId: command.id, steps, previousEngine: "elevenlabs" }, token));
      return response.json();
    };
    const first = await step([]);
    const listed = { ...first.actions[0], result: { ok: true, tabs: [{ id: 2, host: "youtube.com" }] } };
    const second = await step([listed]);
    expect(second).toMatchObject({ engine: "elevenlabs", actions: [{ name: "close_tabs", confirm: true, args: { tabIds: [2] } }] });
    expect(await step([listed, { ...second.actions[0], result: { ok: true, summary: "Closed the YouTube tab." } }])).toMatchObject({ done: true, engine: "elevenlabs", reply: "Closed the YouTube tab." });
    expect(mock.inputs[3]).toMatchObject({ type: "user_message", text: expect.stringContaining("youtube.com") });
    expect(mock.closed).toHaveBeenCalledTimes(3);
  });

  it("keeps the SMS route on its existing planner even when the client claims a popup source", async () => {
    const { sessionId, token } = await pairedSession();
    const goal = "Open a Google Doc";
    const command = await db().insertCommand({ session_id: sessionId, type: "agent_task", payload: { text: goal }, source: "sms", expires_at: new Date(Date.now() + 60_000).toISOString(), provider_message_id: "test-linq-message" });
    const mock = mockConversation();
    const response = await agent(post("agent", { goal, commandId: command.id, source: "popup" }, token));
    expect(await response.json()).toMatchObject({ engine: "rules" });
    expect(mock.fetcher).not.toHaveBeenCalled();
  });

  it("uses Groq when ElevenLabs cannot connect", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-groq");
    const fetcher = vi.fn(async (url: URL | string) => String(url).includes("elevenlabs.io")
      ? new Response(null, { status: 403 })
      : Response.json({ choices: [{ message: { content: '{"type":"stop_focus","payload":{}}' } }] }));
    vi.stubGlobal("fetch", fetcher);
    const response = await plan(post("demo/plan", { text: "Stop my focus session" }));
    expect(await response.json()).toMatchObject({ engine: "groq", simulated: false, command: { type: "stop_focus" } });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
