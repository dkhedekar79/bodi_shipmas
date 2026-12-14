// Offline tests: Nebius is mocked; no network, no real credentials.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { planWithNebius, parseModelOutput, getNebiusConfig, NebiusError } from "@/lib/nebius";

const ENV = { NEBIUS_API_KEY: "test-key-not-real", NEBIUS_MODEL_ID: "meta-llama/Llama-3.3-70B-Instruct" };

function mockFetch(body: unknown, init: { status?: number; raw?: string } = {}) {
  return vi.fn(async (_url: string | URL | Request, _opts?: RequestInit) =>
    new Response(init.raw ?? JSON.stringify(body), { status: init.status ?? 200, headers: { "content-type": "application/json" } }));
}
const USAGE = { prompt_tokens: 210, completion_tokens: 48, total_tokens: 258 };
const completion = (content: string, usage: Record<string, number> | null = USAGE) =>
  ({ model: "meta-llama/Llama-3.3-70B-Instruct", ...(usage ? { usage } : {}), choices: [{ message: { content } }] });

let clock = 0;
const now = () => clock;

describe("Nebius planner (mocked)", () => {
  beforeEach(() => { clock = 1000; });

  it("success: returns a validated command with model, latency and API-reported tokens", async () => {
    const f = mockFetch(completion(JSON.stringify({ type: "setup_workspace", payload: { task: "History essay", duration: 25, urls: ["https://docs.new", "https://docs.google.com/document/u/0/create", "https://en.wikipedia.org/wiki/History"], outline: ["Introduction", "Evidence", "Conclusion"] } })));
    const p = planWithNebius("Help me start my history essay. Give me 25 minutes.", undefined, {
      env: ENV, fetchImpl: f as unknown as typeof fetch, now: () => { const t = clock; clock += 812; return t; },
    });
    const { result, telemetry } = await p;
    expect(result).toEqual({ ok: true, command: { type: "setup_workspace", payload: { task: "History essay", duration: 25, urls: ["https://en.wikipedia.org/wiki/History"], outline: ["Introduction", "Evidence", "Conclusion"] } } });
    expect(telemetry).toMatchObject({ provider: "nebius-token-factory", model: "meta-llama/Llama-3.3-70B-Instruct", latencyMs: 812, promptTokens: 210, completionTokens: 48, totalTokens: 258 });
    // The request goes to Token Factory with the configured model and server-side key.
    const [url, opts] = f.mock.calls[0];
    expect(String(url)).toBe("https://api.tokenfactory.nebius.com/v1/chat/completions");
    expect(JSON.parse(String(opts!.body)).model).toBe(ENV.NEBIUS_MODEL_ID);
    expect((opts!.headers as Record<string, string>).Authorization).toBe("Bearer test-key-not-real");
  });

  it("changed input: a break request yields start_break, and the user text is what is sent", async () => {
    const f = mockFetch(completion('```json\n{"type":"start_break","payload":{"duration":10}}\n```'));
    const { result } = await planWithNebius("can I take a 10 minute break?", "Biology", { env: ENV, fetchImpl: f as unknown as typeof fetch, now });
    expect(result).toEqual({ ok: true, command: { type: "start_break", payload: { duration: 10 } } });
    const sent = JSON.parse(JSON.parse(String(f.mock.calls[0][1]!.body)).messages[1].content);
    expect(sent).toEqual({ message: "can I take a 10 minute break?", currentTask: "Biology" });
  });

  it("does not invent token usage when the API omits it", async () => {
    const f = mockFetch(completion('{"type":"stop_focus","payload":{}}', null));
    const { telemetry } = await planWithNebius("stop", undefined, { env: ENV, fetchImpl: f as unknown as typeof fetch, now });
    expect(telemetry.promptTokens).toBeNull();
    expect(telemetry.completionTokens).toBeNull();
    expect(telemetry.totalTokens).toBeNull();
    expect(telemetry.tokensPerSec).toBeNull();
  });

  it("passes through a clarification request", async () => {
    const f = mockFetch(completion('{"clarification":"How long do you want to focus for?"}'));
    const { result } = await planWithNebius("help", undefined, { env: ENV, fetchImpl: f as unknown as typeof fetch, now });
    expect(result).toEqual({ ok: false, clarification: "How long do you want to focus for?" });
  });

  it.each([
    ["prose instead of JSON", "Sure! I'll set up your essay now."],
    ["broken JSON", '{"type":"setup_workspace","payload":{'],
    ["unknown command type", '{"type":"run_shell","payload":{"cmd":"rm -rf /"}}'],
    ["non-allowlisted URL", '{"type":"setup_workspace","payload":{"task":"x","duration":25,"urls":["https://evil.example"]}}'],
    ["duration out of range", '{"type":"start_focus","payload":{"task":"x","duration":500}}'],
  ])("malformed output (%s) is rejected with telemetry kept", async (_n, content) => {
    const f = mockFetch(completion(content));
    const err = await planWithNebius("x", undefined, { env: ENV, fetchImpl: f as unknown as typeof fetch, now }).catch((e) => e);
    expect(err).toBeInstanceOf(NebiusError);
    expect(err.code).toBe("malformed_output");
    expect(err.telemetry?.model).toBe("meta-llama/Llama-3.3-70B-Instruct");
  });

  it("failure: HTTP error surfaces as http_error with the status and provider message", async () => {
    const f = mockFetch({ error: { message: "The model `bad/model` does not exist" } }, { status: 404 });
    const err = await planWithNebius("x", undefined, { env: ENV, fetchImpl: f as unknown as typeof fetch, now }).catch((e) => e);
    expect(err.code).toBe("http_error");
    expect(err.message).toContain("404");
    expect(err.message).toContain("does not exist");
    expect(err.message).not.toContain("test-key-not-real");
  });

  it("failure: network error and empty content", async () => {
    const boom = vi.fn(async () => { throw new TypeError("fetch failed"); });
    await expect(planWithNebius("x", undefined, { env: ENV, fetchImpl: boom as unknown as typeof fetch, now })).rejects.toMatchObject({ code: "network_error" });
    const empty = mockFetch({ model: "m", choices: [] });
    await expect(planWithNebius("x", undefined, { env: ENV, fetchImpl: empty as unknown as typeof fetch, now })).rejects.toMatchObject({ code: "malformed_output" });
  });

  it("is not configured without a key or with placeholders, and never calls the network", async () => {
    expect(getNebiusConfig({})).toBeNull();
    expect(getNebiusConfig({ NEBIUS_API_KEY: "your-nebius-api-key", NEBIUS_MODEL_ID: "x" })).toBeNull();
    const f = mockFetch({});
    await expect(planWithNebius("x", undefined, { env: {}, fetchImpl: f as unknown as typeof fetch })).rejects.toMatchObject({ code: "not_configured" });
    expect(f).not.toHaveBeenCalled();
  });

  it("parseModelOutput tolerates code fences and surrounding text", () => {
    expect(parseModelOutput('Here you go:\n```json\n{"type":"stop_focus","payload":{}}\n```')).toEqual({ ok: true, command: { type: "stop_focus", payload: {} } });
  });
});

describe("plan() wiring: live vs simulated", () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; vi.unstubAllGlobals(); });

  it("without Nebius config it is labelled simulated and makes no network call", async () => {
    delete process.env.NEBIUS_API_KEY; delete process.env.NEBIUS_MODEL_ID;
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    const { plan } = await import("@/lib/ai");
    const r = await plan("Start my history essay for 25 minutes");
    expect(r).toMatchObject({ ok: true, engine: "rules", simulated: true, telemetry: null, fallbackReason: "not_configured" });
    expect(f).not.toHaveBeenCalled();
  });

  it("with Nebius config it is live and reports the model", async () => {
    Object.assign(process.env, ENV);
    vi.stubGlobal("fetch", mockFetch(completion('{"type":"start_focus","payload":{"task":"Maths","duration":45}}')));
    const { plan } = await import("@/lib/ai");
    const r = await plan("maths for 45");
    expect(r).toMatchObject({ ok: true, engine: "nebius", simulated: false, command: { type: "start_focus" } });
    expect(r.telemetry?.model).toBe("meta-llama/Llama-3.3-70B-Instruct");
  });

  it("falls back to simulated rules when the model output is malformed", async () => {
    Object.assign(process.env, ENV);
    vi.stubGlobal("fetch", mockFetch(completion("I cannot do that")));
    const { plan } = await import("@/lib/ai");
    const r = await plan("Start my history essay for 25 minutes");
    expect(r).toMatchObject({ ok: true, engine: "rules", simulated: true, fallbackReason: "malformed_output" });
    expect(r.telemetry?.model).toBe("meta-llama/Llama-3.3-70B-Instruct");
  });
});

describe("rule-based planner", () => {
  it("reads singular 'minute' durations", async () => {
    const { rulePlan } = await import("@/lib/planner");
    expect(rulePlan("can I take a 10 minute break?")).toEqual({ ok: true, command: { type: "start_break", payload: { duration: 10 } } });
  });
});

describe("trackShipmasUser", () => {
  afterEach(() => { delete process.env.MS_INGEST_KEY; vi.unstubAllGlobals(); });
  it("does nothing without MS_INGEST_KEY", async () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    const { trackShipmasUser } = await import("@/lib/shipmas");
    await trackShipmasUser("+447700900123");
    expect(f).not.toHaveBeenCalled();
  });
  it("sends only a hashed id, never the raw number, and swallows errors", async () => {
    process.env.MS_INGEST_KEY = "test-ingest-key";
    const f = vi.fn(async () => { throw new Error("down"); }); vi.stubGlobal("fetch", f);
    const { trackShipmasUser } = await import("@/lib/shipmas");
    await expect(trackShipmasUser("+447700900123")).resolves.toBeUndefined();
    const body = JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body).toMatchObject({ project_id: "bodi-your-ai-productivity-assistant-fcd17c", channel: "linq" });
    expect(body.hashed_person_id).toMatch(/^u_[0-9a-f]{24}$/);
    expect(JSON.stringify(body)).not.toContain("7700900123");
  });
});
