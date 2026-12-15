// Offline tests for the Bodi agent loop: Nebius is mocked; the "extension" is a fake browser.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi } from "vitest";
import { agentTurn, nebiusAgentTurn, buildMessages } from "@/lib/agent";
import { lockInActions, ruleAgentTurn, validateToolArgs, toAction, parseSteps, MAX_AGENT_STEPS, type AgentStep, type AgentAction } from "@/lib/agent-tools";

const ENV = { NEBIUS_API_KEY: "test-key-not-real", NEBIUS_MODEL_ID: "zai-org/GLM-test" };
const USAGE = { prompt_tokens: 900, completion_tokens: 60, total_tokens: 960 };
const toolCall = (id: string, name: string, args: unknown) => ({ id, type: "function", function: { name, arguments: JSON.stringify(args) } });
const reply = (message: Record<string, unknown>) => ({ model: ENV.NEBIUS_MODEL_ID, usage: USAGE, choices: [{ message }] });

/** Scripted model: returns each response in order and records the requests. */
function scriptedModel(responses: unknown[]) {
  const calls: any[] = [];
  const f = vi.fn(async (_url: unknown, opts?: RequestInit) => {
    calls.push(JSON.parse(String(opts!.body)));
    const r = responses.shift();
    return new Response(JSON.stringify(r), { status: 200, headers: { "content-type": "application/json" } });
  });
  return { f: f as unknown as typeof fetch, calls };
}

/** A tiny fake browser that executes actions the way the extension does and returns summaries. */
function fakeBrowser() {
  const tabs = [
    { id: 1, title: "History essay - Google Docs", host: "docs.google.com", active: true, audible: false },
    { id: 2, title: "Cat videos - YouTube", host: "youtube.com", active: false, audible: true },
    { id: 3, title: "r/all", host: "reddit.com", active: false, audible: false },
    { id: 4, title: "Battle of Hastings - Wikipedia", host: "en.wikipedia.org", active: false, audible: false },
  ];
  const log: string[] = [];
  const run = (a: AgentAction): unknown => {
    if (a.rejected) return { ok: false, error: a.rejected };
    log.push(`${a.name} ${JSON.stringify(a.args)}`);
    switch (a.name) {
      case "list_tabs": return { ok: true, tabs };
      case "get_current_tab": return { ok: true, tab: tabs[0] };
      case "close_tabs": return { ok: true, summary: `Closed ${(a.args.tabIds as number[]).length} tabs.` };
      case "new_document": return { ok: true, summary: `Opened a new Google ${a.args.kind}.` };
      case "block_site": return { ok: true, summary: `Blocked ${a.args.domain}.` };
      case "start_focus": return { ok: true, summary: `Started a ${a.args.duration} minute focus block.` };
      default: return { ok: true, summary: `Did ${a.name}.` };
    }
  };
  return { run, log };
}

/** Drive the loop like the extension does. */
async function drive(goal: string, opts: Parameters<typeof agentTurn>[3], ctx = {}) {
  const b = fakeBrowser();
  const steps: AgentStep[] = [];
  for (let i = 0; i < 20; i++) {
    const t = await agentTurn(goal, steps, ctx, opts);
    if (t.done) return { reply: t.reply, steps, log: b.log, meta: t };
    for (const a of t.actions) steps.push({ id: a.id, name: a.name, args: a.args, result: b.run(a) });
  }
  throw new Error("loop did not finish");
}

describe("agent tool validation", () => {
  it("normalises URLs and domains and rejects unsafe ones", () => {
    expect(validateToolArgs("open_url", { url: "wikipedia.org" })).toEqual({ url: "https://wikipedia.org/", background: false });
    expect(() => validateToolArgs("open_url", { url: "javascript:alert(1)" })).toThrow();
    expect(() => validateToolArgs("open_url", { url: "chrome://settings" })).toThrow();
    expect(validateToolArgs("block_site", { domain: "https://www.YouTube.com/watch?v=1" })).toEqual({ domain: "youtube.com" });
    expect(() => validateToolArgs("start_focus", { task: "x", duration: 500 })).toThrow();
    expect(() => validateToolArgs("rm_rf", {})).toThrow();
  });
  it("marks destructive tools for confirmation and keeps invalid calls with a reason", () => {
    expect(toAction("a", "close_tabs", '{"tabIds":[2]}')).toMatchObject({ confirm: true, args: { tabIds: [2] } });
    expect(toAction("b", "open_url", "{not json")).toMatchObject({ rejected: expect.stringContaining("JSON") });
    expect(toAction("c", "format_disk", {})).toMatchObject({ rejected: expect.stringContaining("unknown tool") });
  });
  it("drops unknown tools from the client transcript", () => {
    expect(parseSteps([{ id: "x", name: "evil", args: {} }, { id: "y", name: "list_tabs", args: {}, result: { ok: true } }])).toHaveLength(1);
  });
});

describe("Nebius agent loop (mocked)", () => {
  it("runs a multi-step request: look at tabs, then act, then reply", async () => {
    const m = scriptedModel([
      reply({ content: null, tool_calls: [toolCall("c1", "list_tabs", {})] }),
      reply({ content: null, tool_calls: [toolCall("c2", "close_tabs", { tabIds: [2, 3] }), toolCall("c3", "new_document", { kind: "doc" }), toolCall("c4", "block_site", { domain: "youtube.com" })] }),
      reply({ content: "Closed YouTube and Reddit, opened a fresh doc and blocked YouTube. Lock in!" }),
    ]);
    const r = await drive("close distracting tabs, open a new doc and block youtube", { env: ENV, fetchImpl: m.f, now: () => 0 });
    expect(r.reply).toMatch(/Closed YouTube/);
    expect(r.meta).toMatchObject({ engine: "nebius", simulated: false });
    expect(r.log).toEqual(["list_tabs {}", 'close_tabs {"tabIds":[2,3]}', 'new_document {"kind":"doc"}', 'block_site {"domain":"youtube.com"}']);
    // Tools are offered, and on turn 3 the model sees the prior tool calls and their results.
    expect(m.calls[0].tools.map((t: any) => t.function.name)).toContain("close_tabs");
    const last = m.calls[2].messages;
    expect(last.filter((x: any) => x.role === "tool")).toHaveLength(4);
    expect(last.find((x: any) => x.tool_call_id === "c2").content).toContain("Closed 2 tabs");
  });

  it("feeds an invalid tool call back as an error instead of executing it", async () => {
    const m = scriptedModel([
      reply({ tool_calls: [toolCall("c1", "open_url", { url: "file:///etc/passwd" })] }),
      reply({ content: "I can only open web pages." }),
    ]);
    const r = await drive("open my passwords file", { env: ENV, fetchImpl: m.f, now: () => 0 });
    expect(r.log).toEqual([]);
    expect(r.steps[0].result).toMatchObject({ ok: false });
    expect(r.reply).toMatch(/only open web pages/);
  });

  it("enforces the step cap by asking for a final reply without tools", async () => {
    const steps: AgentStep[] = Array.from({ length: MAX_AGENT_STEPS }, (_, i) => ({ id: `s${i}`, name: "list_tabs", args: {}, result: { ok: true } }));
    const m = scriptedModel([reply({ content: "Done what I could." })]);
    const r = await nebiusAgentTurn("loop forever", steps, {}, { env: ENV, fetchImpl: m.f, now: () => 0 });
    expect(r.turn).toEqual({ done: true, reply: "Done what I could." });
    expect(m.calls[0].tools).toBeUndefined();
  });

  it("falls back to the labelled rule agent when Nebius fails before any step", async () => {
    const f = vi.fn(async () => new Response('{"error":{"message":"model not found"}}', { status: 404 })) as unknown as typeof fetch;
    const t = await agentTurn("block reddit", [], {}, { env: ENV, fetchImpl: f });
    expect(t).toMatchObject({ engine: "rules", simulated: true, fallbackReason: "http_error", done: false });
    expect((t as any).fallbackDetail).toContain("model not found");
  });

  it("wraps up honestly when Nebius fails mid-run", async () => {
    const f = vi.fn(async () => new Response("bad", { status: 500 })) as unknown as typeof fetch;
    const steps: AgentStep[] = [{ id: "a", name: "new_document", args: { kind: "doc" }, result: { ok: true, summary: "Opened a new Google doc." } }];
    const t = await agentTurn("new doc and more", steps, {}, { env: ENV, fetchImpl: f });
    expect(t).toMatchObject({ done: true, reply: "Opened a new Google doc.", simulated: true });
  });

  it("puts the request and focus session in the user message", () => {
    const msgs = buildMessages("open gmail", [], { task: "Essay", status: "active" });
    expect(JSON.parse(msgs[1].content as string)).toMatchObject({ request: "open gmail", focusSession: { task: "Essay" } });
  });
});

describe("rule-based agent (no key)", () => {
  const noKey = { env: {} };
  it("closes distracting tabs after looking at them, then opens a doc", async () => {
    const r = await drive("close my distracting tabs and open a new doc", noKey);
    expect(r.meta).toMatchObject({ engine: "rules", simulated: true });
    expect(r.log[0]).toBe("list_tabs {}");
    expect(r.log).toContain('close_tabs {"tabIds":[2,3]}');
    expect(r.log).toContain('new_document {"kind":"doc"}');
    expect(r.reply).toMatch(/Closed 2 tabs.*new Google doc/);
  });
  it("handles searches, opening known sites, blocking and reminders", async () => {
    const r = await drive("search the battle of hastings on wikipedia, open gmail, block tiktok and remind me in 20 minutes to stretch", noKey);
    expect(r.log).toEqual([
      'web_search {"query":"the battle of hastings","site":"wikipedia"}',
      'open_url {"url":"https://mail.google.com/","background":false}',
      'block_site {"domain":"tiktok.com"}',
      'set_reminder {"minutes":20,"message":"stretch"}',
    ]);
  });
  it("starts a focus block from a plain study request", async () => {
    const r = await drive("help me start my history essay for 45 minutes", noKey);
    expect(r.log[0]).toMatch(/^start_focus .*"duration":45/);
    expect(r.log.map(line => line.split(" ")[0])).toEqual(["start_focus", "set_outline"]);
    expect(r.log.some((l) => l.startsWith("set_outline"))).toBe(true);
  });
  it("explains what it can do when it doesn't understand", () => {
    expect(ruleAgentTurn("asdf qwerty zxcv", [])).toMatchObject({ done: true, reply: expect.stringContaining("I can") });
  });
});

describe("smarter intents (rule agent)", () => {
  const now = new Date("2026-12-12T10:00:00");
  const first = (goal: string) => {
    const t = ruleAgentTurn(goal, [], undefined, now);
    return t.done ? [] : t.actions.map((a) => ({ name: a.name, args: a.args }));
  };
  it.each([
    ["open a powerpoint", "slides"], ["make me a presentation", "slides"], ["open powerpoint", "slides"],
    ["new microsoft powerpoint", "powerpoint"], ["open a Google Doc", "doc"], ["create a Google Keep note", "keep"], ["I need a spreadsheet for my budget", "sheet"], ["open excel", "sheet"],
    ["start a word doc", "doc"], ["create a survey", "form"], ["new notion page", "notion"], ["start a google meet", "meeting"],
  ])("%s → new_document %s", (goal, kind) => {
    expect(first(goal)).toEqual([{ name: "new_document", args: { kind } }]);
  });
  it("opens apps by name instead of searching", () => {
    expect(first("open notion")).toEqual([{ name: "open_url", args: { url: "https://www.notion.so/", background: false } }]);
    expect(first("open canva")[0].args.url).toBe("https://www.canva.com/");
    expect(first("go to bbc news")[0].args.url).toBe("https://www.bbc.co.uk/news");
  });
  it("drafts emails and calendar events", () => {
    expect(first("email bob@example.com about the project deadline")).toEqual([{ name: "compose_email", args: { to: "bob@example.com", subject: "The project deadline", body: "" } }]);
    expect(first("schedule study group tomorrow at 3pm")).toEqual([{ name: "create_event", args: { title: "study group", details: "", location: "", start: "2026-12-13T15:00" } }]);
  });
  it("starts a study session with an outline", () => {
    const actions = first("set me up for my history essay for 45 minutes");
    expect(actions).toEqual([
      { name: "start_focus", args: { task: "History Essay", duration: 45 } },
      { name: "set_outline", args: { items: ["Introduction", "Evidence", "Conclusion"] } },
    ]);
  });
  it("drops model-suggested tabs and persistent rules from a plain lock-in, before or after the timer starts", () => {
    const focus = toAction("focus", "start_focus", { task: "Chemistry", duration: 25 });
    const tabs = toAction("tabs", "open_workspace", { title: "Chemistry", urls: ["https://www.khanacademy.org/"] });
    const block = toAction("block", "block_site", { domain: "youtube.com" });
    const request = "open up a study session for chemistry";
    expect(lockInActions(request, [], [focus, tabs, block])).toEqual({ done: false, actions: [focus] });
    const later = lockInActions(request, [{ ...focus, result: { ok: true } }], [tabs, block]);
    expect(later.done ? [] : later.actions.map(action => action.name)).toEqual(["set_outline"]);
    expect(lockInActions("start my chemistry revision and open Khan Academy", [], [focus, tabs]))
      .toEqual({ done: false, actions: [focus, tabs] });
    const early = lockInActions(request, [], [tabs]);
    expect(!early.done && early.actions.map(action => action.name)).toEqual(["start_focus", "set_outline"]);
  });
  it.each([
    "set me up for my PowerPoint presentation",
    "start a 25-minute focus timer for my PowerPoint",
    "help me start writing notes for biology",
    "set me up for my essay",
  ])("starts focus without creating a file for %s", (goal) => {
    const actions = first(goal);
    expect(actions[0]?.name).toBe("start_focus");
    expect(actions.some((action) => action.name === "new_document")).toBe(false);
    for (const action of actions.filter((action) => action.name === "open_workspace")) {
      expect(action.args.documents).toEqual([]);
    }
  });
  it("blocks social media as a group", () => {
    expect(first("block social media").map((x) => x.args.domain)).toEqual(["youtube.com", "tiktok.com", "instagram.com", "reddit.com", "x.com"]);
  });
  it("the model is told what the rule parser would do", () => {
    const msgs = buildMessages("open a powerpoint", [], {});
    expect(JSON.parse(msgs[1].content as string).ruleHint).toEqual([{ tool: "new_document", args: { kind: "slides" } }]);
  });
});

describe("breaks by text", () => {
  it.each([["give me a 5 minute break", 5], ["can I take a 10 min break", 10], ["I need a break", 5]])("%s → start_break %i", (goal, duration) => {
    const t = ruleAgentTurn(goal, []);
    expect(t.done ? [] : t.actions.map((a) => [a.name, a.args])).toEqual([["start_break", { duration }]]);
  });
});

describe("page tools", () => {
  it("validates refs, keys and scrolling", () => {
    expect(validateToolArgs("click_control", { ref: "e12", double: true })).toEqual({ ref: "e12", double: true });
    expect(() => validateToolArgs("click_control", { ref: "button" })).toThrow();
    expect(validateToolArgs("type_text", { tabId: 4, ref: "e3", text: "osmosis", submit: true })).toEqual({ tabId: 4, ref: "e3", text: "osmosis", submit: true });
    expect(() => validateToolArgs("type_text", { text: "" })).toThrow();
    expect(validateToolArgs("press_key", { key: "Ctrl+A" })).toEqual({ key: "Ctrl+A" });
    expect(() => validateToolArgs("press_key", { key: "rm -rf" })).toThrow();
    expect(validateToolArgs("scroll_page", { to: "bottom" })).toEqual({ direction: "down", to: "bottom" });
    expect(() => validateToolArgs("scroll_page", { amount: 50 })).toThrow();
    expect(validateToolArgs("navigate_tab", { tabId: 2 })).toEqual({ tabId: 2, action: "back" });
    expect(() => validateToolArgs("navigate_tab", { url: "javascript:alert(1)" })).toThrow();
  });
  it("lets the model scroll and click repeatedly but keeps them out of the recap", async () => {
    const { REPEATABLE_TOOLS, QUIET_TOOLS, summarise } = await import("@/lib/agent-tools");
    expect(REPEATABLE_TOOLS.test("scroll_page")).toBe(true);
    expect(REPEATABLE_TOOLS.test("block_site")).toBe(false);
    expect(QUIET_TOOLS.test("inspect_page")).toBe(true);
    expect(summarise([{ id: "a", name: "scroll_page", args: {}, result: { ok: true, summary: "Scrolled down." } }])).toBe("Nothing needed changing.");
  });
});
