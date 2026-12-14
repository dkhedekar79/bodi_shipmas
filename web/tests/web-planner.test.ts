import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as demoPlan } from "@/app/api/demo/plan/route";
import { POST as session } from "@/app/api/session/route";
import { POST as webPlan } from "@/app/api/plan/route";
import { plan } from "@/lib/ai";

const groqUrl = "https://api.groq.com/openai/v1/chat/completions";
const nebiusUrl = "https://api.tokenfactory.nebius.com/v1/chat/completions";
const prompt = "Help me write a history essay for 25 minutes";

function completion(content: unknown, model: string) {
  return Response.json({
    model,
    usage: { prompt_tokens: 58, completion_tokens: 42, total_tokens: 100 },
    choices: [{ message: { content: JSON.stringify(content) } }],
  });
}

function post(path: string, body: unknown, token?: string) {
  return new Request(`https://bodi.test/api/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  });
}

describe("web planner provider routing", () => {
  beforeEach(() => {
    vi.stubEnv("GROQ_API_KEY", "test-groq");
    vi.stubEnv("NEBIUS_API_KEY", "test-nebius");
    vi.stubEnv("NEBIUS_MODEL_ID", "test-nebius-model");
    vi.stubEnv("NEBIUS_BASE_URL", "");
    vi.stubEnv("SUPABASE_URL", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("uses Groq for the public demo and reports the actual provider and model usage", async () => {
    const fetcher = vi.fn((_: string, _options: RequestInit) => Promise.resolve(completion({
      type: "setup_workspace",
      payload: { task: "History essay", duration: 25, urls: ["https://docs.new"], outline: ["Pick a thesis", "Gather evidence"] },
    }, "openai/gpt-oss-20b")));
    vi.stubGlobal("fetch", fetcher);

    const response = await demoPlan(post("demo/plan", { text: prompt }));
    expect(await response.json()).toMatchObject({
      engine: "groq", simulated: false, command: { type: "setup_workspace", payload: { urls: [] } },
      telemetry: { provider: "groq", model: "openai/gpt-oss-20b", totalTokens: 100 },
    });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(groqUrl, expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Bearer test-groq" }),
    }));
    expect(JSON.parse(String(fetcher.mock.calls[0][1].body))).toMatchObject({
      model: "openai/gpt-oss-20b", response_format: { type: "json_object" },
    });
  });

  it("falls back from a Groq rate limit to Nebius on the authenticated web route", async () => {
    const created = await session(post("session", { task: "History essay", duration: 25 }));
    expect(created.status).toBe(201);
    const { token } = await created.json();
    const fetcher = vi.fn((url: string, _options: RequestInit) => Promise.resolve(url === groqUrl
      ? new Response(null, { status: 429 })
      : completion({ clarification: "Which chapter are you working on?" }, "test-nebius-model")));
    vi.stubGlobal("fetch", fetcher);

    const response = await webPlan(post("plan", { text: prompt }, token));
    expect(await response.json()).toMatchObject({ ok: false, engine: "nebius", simulated: false, clarification: "Which chapter are you working on?" });
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([groqUrl, nebiusUrl]);
    for (const [, options] of fetcher.mock.calls) {
      const body = JSON.parse(String(options.body));
      expect(JSON.parse(body.messages[1].content)).toEqual({ message: prompt, currentTask: "History essay" });
    }
  });

  it("rejects unsafe Groq plans and keeps rule results labelled when Nebius is unavailable", async () => {
    vi.stubEnv("NEBIUS_API_KEY", "");
    const fetcher = vi.fn(async () => completion({
      type: "setup_workspace", payload: { task: "History essay", duration: 25, urls: ["https://example.com"] },
    }, "openai/gpt-oss-20b"));
    vi.stubGlobal("fetch", fetcher);

    const response = await demoPlan(post("demo/plan", { text: prompt }));
    expect(await response.json()).toMatchObject({
      engine: "rules", simulated: true, fallbackReason: "groq_unavailable",
      command: { type: "setup_workspace", payload: { urls: [] } },
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("leaves the shared Nebius planner on Nebius even when Groq is configured", async () => {
    const fetcher = vi.fn(async () => completion({ type: "stop_focus", payload: {} }, "test-nebius-model"));
    vi.stubGlobal("fetch", fetcher);

    expect(await plan("stop")).toMatchObject({ engine: "nebius", simulated: false });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(nebiusUrl, expect.anything());
  });
});
