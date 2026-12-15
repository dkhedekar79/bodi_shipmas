import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as agent } from "@/app/api/agent/route";
import { POST as start } from "@/app/api/session/route";
import { POST as pair } from "@/app/api/pair/route";
import { POST as queueCommand } from "@/app/api/commands/route";
import { POST as startWorkspace } from "@/app/api/start/route";
import { POST as askVision } from "@/app/api/vision/ask/route";
import { blindSteps, parseImages, seenSteps, toAction, type AgentStep } from "@/lib/agent-tools";

const signedUrl = "wss://api.elevenlabs.io/v1/convai/conversation?token=test-token";
const uploadUrl = "https://api.elevenlabs.io/v1/convai/conversations/conv_123/files";
const groqUrl = "https://api.groq.com/openai/v1/chat/completions";
const PIXEL = Buffer.from("fake-jpeg-bytes").toString("base64");
const CAMERA_PHOTO = Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64");
const QUESTION = "Is the direction of the arrow in my diagram right?";

function post(route: string, body: unknown, token?: string) {
  return new Request(`https://bodi.test/api/${route}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  });
}

async function pairedCommand(goal: string) {
  const session = await start(post("session", { task: "Design review", duration: 25 }));
  const { pairingCode, token: webToken } = await session.json();
  const { token } = await (await pair(post("pair", { pairingCode }))).json();
  const command = await (await queueCommand(post("commands", { type: "agent_task", payload: { text: goal } }, webToken))).json();
  return { token, commandId: command.id as string };
}

async function visionRequest(body: unknown) {
  const workspace = await startWorkspace(post("start", { acceptTerms: true }));
  const req = post("vision/ask", body);
  req.headers.set("cookie", workspace.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; "));
  req.headers.set("host", "bodi.test");
  req.headers.set("origin", "https://bodi.test");
  return req;
}

/** An ElevenLabs conversation that reports conv_123 and answers whatever arrives. */
function mockConversation(reply: unknown, { uploadStatus = 200, greeting = false } = {}) {
  const inputs: Record<string, unknown>[] = [];
  const uploads: { url: string; init?: RequestInit }[] = [];
  class MockSocket extends EventTarget {
    constructor() { super(); queueMicrotask(() => this.dispatchEvent(new Event("open"))); }
    send(raw: string) {
      const message = JSON.parse(raw);
      inputs.push(message);
      if (message.type === "conversation_initiation_client_data") {
        this.emit({ type: "conversation_initiation_metadata", conversation_initiation_metadata_event: { conversation_id: "conv_123" } });
        if (greeting) this.emit({ type: "agent_response", agent_response_event: { agent_response: "Hi, I’m Bodi!" } });
      } else if (message.type === "user_message" || message.type === "multimodal_message") {
        this.emit({ type: "agent_response", agent_response_event: { agent_response: typeof reply === "string" ? reply : JSON.stringify(reply) } });
      }
    }
    close() {}
    emit(event: unknown) { queueMicrotask(() => this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(event) }))); }
  }
  vi.stubGlobal("WebSocket", MockSocket);
  vi.stubGlobal("fetch", vi.fn(async (url: URL | string, init?: RequestInit) => {
    const href = String(url);
    if (href === uploadUrl) {
      uploads.push({ url: href, init });
      return uploadStatus === 200 ? Response.json({ file_id: "file_abc" }) : new Response("bad", { status: uploadStatus });
    }
    return Response.json({ signed_url: signedUrl });
  }));
  return { inputs, uploads };
}

const shotStep = (id = "action_0"): AgentStep => ({ id, name: "take_screenshot", args: {}, result: { ok: true, summary: "Took a screenshot.", screenshot: "attached to this turn" } });

describe("screenshots", () => {
  beforeEach(() => {
    vi.stubEnv("ELEVENLABS_API_KEY", "test-elevenlabs");
    vi.stubEnv("ELEVENLABS_AGENT_ID", "agent_test_assistant");
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("BODI_AI_PROVIDER", "");
    vi.stubEnv("NEBIUS_API_KEY", "");
    vi.stubEnv("SUPABASE_URL", "");
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("accepts take_screenshot with an optional tab id", () => {
    expect(toAction("a", "take_screenshot", { tabId: 7 })).toMatchObject({ args: { tabId: 7 }, confirm: false });
    expect(toAction("a", "take_screenshot", { tabId: -1 }).rejected).toBeTruthy();
  });

  it("keeps only the newest valid image that belongs to a screenshot step", () => {
    const steps = [shotStep("s1"), shotStep("s2")];
    expect(parseImages([{ stepId: "s1", mime: "image/jpeg", data: PIXEL }, { stepId: "s2", mime: "image/png", data: PIXEL }], steps)).toEqual([{ stepId: "s2", mime: "image/png", data: PIXEL }]);
    expect(parseImages([{ stepId: "nope", mime: "image/jpeg", data: PIXEL }], steps)).toEqual([]);
    expect(parseImages([{ stepId: "s1", mime: "image/gif", data: PIXEL }], steps)).toEqual([]);
    expect(parseImages([{ stepId: "s1", mime: "image/jpeg", data: "<script>" }], steps)).toEqual([]);
    expect(parseImages("x", steps)).toEqual([]);
  });

  it("tells each model the truth about whether it can see the picture", () => {
    const steps = [shotStep("s1"), shotStep("s2")];
    expect(JSON.stringify(blindSteps(steps))).toContain("can't see images");
    const seen = seenSteps(steps, [{ stepId: "s2", mime: "image/jpeg", data: PIXEL }]);
    expect(seen[0].result).toMatchObject({ screenshot: "shown in an earlier turn" });
    expect(seen[1].result).toMatchObject({ screenshot: "attached to this message as an image" });
    expect(steps[1].result).toMatchObject({ screenshot: "attached to this turn" }); // inputs are not mutated
  });

  it("uploads the screenshot into the ElevenLabs conversation and sends it as a multimodal message", async () => {
    const goal = "What does this page look like?";
    const { token, commandId } = await pairedCommand(goal);
    const mock = mockConversation({ reply: "It's a dark dashboard with three charts." });
    const res = await agent(post("agent", { goal, commandId, previousEngine: "elevenlabs", steps: [shotStep()], images: [{ stepId: "action_0", mime: "image/jpeg", data: PIXEL }] }, token));
    expect(await res.json()).toMatchObject({ done: true, engine: "elevenlabs", reply: "It's a dark dashboard with three charts." });
    expect(mock.uploads).toHaveLength(1);
    expect(mock.uploads[0].init?.headers).toEqual({ "xi-api-key": "test-elevenlabs" });
    const file = (mock.uploads[0].init?.body as FormData).get("file") as Blob;
    expect(file.type).toBe("image/jpeg");
    expect(Buffer.from(await file.arrayBuffer()).toString("base64")).toBe(PIXEL);
    const sent = mock.inputs.find((m) => m.type === "multimodal_message")!;
    expect(sent).toMatchObject({ text: { type: "user_message" }, files: [{ type: "file_input", file_id: "file_abc" }] });
    expect((sent.text as { text: string }).text).toContain("attached to this message as an image");
    expect(JSON.stringify(mock.inputs)).not.toContain(PIXEL);
  });

  it("falls back to a text message with a note when the upload fails", async () => {
    const goal = "Check the page";
    const { token, commandId } = await pairedCommand(goal);
    const mock = mockConversation({ reply: "I read the page instead." }, { uploadStatus: 422 });
    const res = await agent(post("agent", { goal, commandId, previousEngine: "elevenlabs", steps: [shotStep()], images: [{ stepId: "action_0", mime: "image/jpeg", data: PIXEL }] }, token));
    expect(await res.json()).toMatchObject({ done: true, reply: "I read the page instead." });
    const sent = mock.inputs.find((m) => m.type === "user_message")!;
    expect(String(sent.text)).toContain("File Input");
    expect(mock.inputs.some((m) => m.type === "multimodal_message")).toBe(false);
  });

  it("answers a camera question using its JPEG and ignores replies before the photo is submitted", async () => {
    const req = await visionRequest({ question: QUESTION, photo: CAMERA_PHOTO });
    const mock = mockConversation("Reverse the arrow so it points toward B.", { greeting: true });
    const res = await askVision(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reply: "Reverse the arrow so it points toward B." });
    expect(mock.uploads).toHaveLength(1);
    const photo = (mock.uploads[0].init?.body as FormData).get("file") as Blob;
    expect(photo.type).toBe("image/jpeg");
    expect(Buffer.from(await photo.arrayBuffer()).toString("base64")).toBe(CAMERA_PHOTO);
    expect(mock.inputs[1]).toMatchObject({
      type: "multimodal_message",
      text: { type: "user_message", text: JSON.stringify({ question: QUESTION }) },
      files: [{ type: "file_input", file_id: "file_abc" }],
    });
  });

  it("rejects unauthenticated and invalid photo requests before calling the AI", async () => {
    const invalid = await visionRequest({ question: QUESTION, photo: PIXEL });
    const mockedFetch = vi.fn();
    vi.stubGlobal("fetch", mockedFetch);
    expect((await askVision(post("vision/ask", { question: QUESTION, photo: CAMERA_PHOTO }))).status).toBe(401);
    const res = await askVision(invalid);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "invalid_photo" });
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  it("generates a diagram from an explicit text prompt without uploading a photo", async () => {
    const question = "Draw a food chain from grass to fox.";
    const req = await visionRequest({ question, mode: "draw" });
    const mock = mockConversation({
      reply: "Arrows show the direction energy flows.",
      diagram: {
        title: "Food chain",
        nodes: [{ slot: 0, label: "Grass" }, { slot: 1, label: "Rabbit" }, { slot: 2, label: "Fox" }, { slot: 10, label: "Out of bounds" }],
        arrows: [[0, 1], [1, 2], [1, 2], [2, 2], [2, 10]],
      },
    });
    const res = await askVision(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      reply: "Arrows show the direction energy flows.",
      diagram: {
        title: "Food chain",
        nodes: [{ slot: 0, label: "Grass" }, { slot: 1, label: "Rabbit" }, { slot: 2, label: "Fox" }],
        arrows: [[0, 1], [1, 2]],
      },
    });
    expect(mock.uploads).toHaveLength(0);
    expect(mock.inputs[1]).toMatchObject({ type: "user_message", text: expect.stringContaining(question) });
  });

  it("returns an error for a rejected camera upload without asking the model to guess", async () => {
    const req = await visionRequest({ question: QUESTION, photo: CAMERA_PHOTO });
    const mock = mockConversation("This must not be returned.", { uploadStatus: 422 });
    const res = await askVision(req);
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: "vision_failed" });
    expect(mock.inputs.map((message) => message.type)).toEqual(["conversation_initiation_client_data"]);
  });

  it("never sends the image to Groq and says the model can't see it", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "");
    vi.stubEnv("GROQ_API_KEY", "test-groq");
    const goal = "Describe the chart";
    const { token, commandId } = await pairedCommand(goal);
    const bodies: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string, init?: RequestInit) => {
      expect(String(url)).toBe(groqUrl);
      bodies.push(String(init?.body));
      return Response.json({ model: "openai/gpt-oss-20b", choices: [{ message: { content: JSON.stringify({ reply: "I'll read the page text instead." }) } }] });
    }));
    const res = await agent(post("agent", { goal, commandId, previousEngine: "groq", steps: [shotStep()], images: [{ stepId: "action_0", mime: "image/jpeg", data: PIXEL }] }, token));
    expect(await res.json()).toMatchObject({ done: true, engine: "groq" });
    expect(bodies.join("")).toContain("can't see images");
    expect(bodies.join("")).not.toContain(PIXEL);
  });
});
