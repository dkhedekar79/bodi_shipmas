import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as agent } from "@/app/api/agent/route";
import { POST as start } from "@/app/api/session/route";
import { POST as pair } from "@/app/api/pair/route";
import { POST as queueCommand } from "@/app/api/commands/route";
import { bestResults, finishFind, isFindRequest, researchQuery, ruleAgentTurn, summarise, toAction, type AgentStep } from "@/lib/agent-tools";
import { linkLabel, splitLinks } from "@/app/lockin/message-text";
import { ruleHint } from "@/lib/agent";

const GOAL = "can u fidn me the best past papers do do for ICLMS admissions test";
const groqUrl = "https://api.groq.com/openai/v1/chat/completions";

const RESULTS = [
  { title: "Google", url: "https://www.google.com/search?q=more", snippet: "" },
  { title: "ICLMS past papers forum", url: "https://www.reddit.com/r/6thForm/comments/abc", snippet: "thread" },
  { title: "ICLMS admissions test | Imperial", url: "https://www.imperial.ac.uk/medicine/study/iclms/", snippet: "Specimen papers" },
  { title: "ICLMS specimen paper", url: "https://www.imperial.ac.uk/media/iclms-specimen.pdf", snippet: "same site" },
  { title: "Video walkthrough", url: "https://www.youtube.com/watch?v=x", snippet: "" },
  { title: "Free ICLMS practice", url: "https://www.medify.co.uk/iclms", snippet: "Practice questions" },
  { title: "ICLMS guide", url: "https://www.themedicportal.com/iclms", snippet: "Guide and papers" },
];
const researched = (results = RESULTS): AgentStep => ({ id: "action_0", name: "research", args: { query: "ICLMS admissions test past papers" }, result: { ok: true, query: "ICLMS admissions test past papers", engine: "google", results } });

function post(route: string, body: unknown, token?: string) {
  return new Request(`https://bodi.test/api/${route}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  });
}

async function pairedCommand(goal: string) {
  const session = await start(post("session", { task: "Revision", duration: 25 }));
  const { pairingCode, token: webToken } = await session.json();
  const { token } = await (await pair(post("pair", { pairingCode }))).json();
  const command = await (await queueCommand(post("commands", { type: "agent_task", payload: { text: goal } }, webToken))).json();
  return { token, commandId: command.id as string };
}

describe("finding things for the user", () => {
  beforeEach(() => {
    vi.stubEnv("ELEVENLABS_API_KEY", "");
    vi.stubEnv("GROQ_API_KEY", "test-groq");
    vi.stubEnv("BODI_AI_PROVIDER", "");
    vi.stubEnv("NEBIUS_API_KEY", "");
    vi.stubEnv("SUPABASE_URL", "");
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("recognises find-and-choose requests, typos included", () => {
    expect(isFindRequest(GOAL)).toBe(true);
    expect(isFindRequest("recommend good websites for LNAT practice")).toBe(true);
    expect(isFindRequest("find my notes on cell biology")).toBe(false);
    expect(isFindRequest("find me videos on cell biology")).toBe(false);
    expect(isFindRequest("set me up for revision")).toBe(false);
    expect(isFindRequest("open gmail")).toBe(false);
  });

  it("turns the request into search words instead of searching the sentence", () => {
    expect(researchQuery(GOAL)).toBe("best past papers ICLMS admissions test");
  });

  it("accepts the search words under other argument names (the 'query required' error)", () => {
    expect(toAction("a", "web_search", { q: "ICLMS past papers" })).toMatchObject({ args: { query: "ICLMS past papers", site: "google" } });
    expect(toAction("a", "research", { search: "ICLMS past papers" })).toMatchObject({ args: { query: "ICLMS past papers" } });
    expect(toAction("a", "research", {}).rejected).toBeTruthy();
    expect(toAction("a", "preview_page", { url: "javascript:alert(1)" }).rejected).toBeTruthy();
    expect(toAction("a", "preview_page", { url: "https://www.imperial.ac.uk/x" })).toMatchObject({ args: { url: "https://www.imperial.ac.uk/x" } });
  });

  it("picks one result per site, skips search engines and video, and puts forums last", () => {
    expect(bestResults([{ results: RESULTS }], 4).map((r) => new URL(r.url).hostname)).toEqual(["www.imperial.ac.uk", "www.medify.co.uk", "www.themedicportal.com", "www.reddit.com"]);
    expect(bestResults([{ results: "nope" }, null])).toEqual([]);
  });

  it("without a model: looks it up, then replies with the best links instead of opening tabs", () => {
    const first = ruleAgentTurn(GOAL, []);
    expect(first).toMatchObject({ done: false, actions: [{ name: "research", args: { query: "best past papers ICLMS admissions test" } }] });
    const second = ruleAgentTurn(GOAL, [{ ...researched(), args: { query: "best past papers ICLMS admissions test" } }]);
    expect(second.done).toBe(true);
    const reply = second.done ? second.reply : "";
    expect(reply.split("\n").filter((l) => l.startsWith("• "))).toEqual([
      "• ICLMS admissions test: https://www.imperial.ac.uk/medicine/study/iclms/",
      "• Free ICLMS practice: https://www.medify.co.uk/iclms",
      "• ICLMS guide: https://www.themedicportal.com/iclms",
    ]);
    expect(reply).toMatch(/Want me to open them\?$/);
  });

  it("without a model: opens the best results in a tab group when the user asks to open them", () => {
    const goal = "find me good ICLMS past papers and open them";
    const query = researchQuery(goal);
    expect(query).toBe("good ICLMS past papers");
    const second = ruleAgentTurn(goal, [{ ...researched(), args: { query } }]);
    const open = !second.done ? second.actions[0] : null;
    expect(open).toMatchObject({ name: "open_workspace", args: { urls: ["https://www.imperial.ac.uk/medicine/study/iclms/", "https://www.medify.co.uk/iclms", "https://www.themedicportal.com/iclms"] } });
    expect(String(open?.args.title)).not.toMatch(/good/i);
  });

  it("falls back to a visible search when the look-up finds nothing (or the extension is too old)", () => {
    const failed: AgentStep = { id: "rule_0", name: "research", args: { query: "best past papers ICLMS admissions test" }, result: { ok: false, error: "this version of the Bodi extension can't do that yet" } };
    expect(ruleAgentTurn(GOAL, [failed])).toMatchObject({ done: false, actions: [{ name: "web_search", args: { query: "best past papers ICLMS admissions test" } }] });
  });

  it("hints the model to research rather than paste the sentence into Google", () => {
    expect(ruleHint(GOAL, {})).toEqual([{ tool: "research", args: { query: "best past papers ICLMS admissions test" } }]);
  });

  it("keeps look-ups out of the final recap", () => {
    expect(summarise([researched()])).toBe("Nothing needed changing.");
  });

  it("adds the links when the model finishes a find request without any", async () => {
    const { token, commandId } = await pairedCommand(GOAL);
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string) => {
      expect(String(url)).toBe(groqUrl);
      return Response.json({ model: "openai/gpt-oss-20b", choices: [{ message: { content: JSON.stringify({ reply: "Found some solid ICLMS papers for you." }) } }] });
    }));
    const res = await agent(post("agent", { goal: GOAL, commandId, previousEngine: "groq", steps: [researched()] }, token));
    const body = await res.json();
    expect(body.done).toBe(true);
    expect(body.reply).toContain("Found some solid ICLMS papers for you.\n• ICLMS admissions test: https://www.imperial.ac.uk/medicine/study/iclms/");
  });

  it("opens tabs only when the user asked for them", () => {
    const opened: AgentStep = { id: "action_1", name: "open_workspace", args: { title: "ICLMS", urls: ["https://www.imperial.ac.uk/"] }, result: { ok: true, summary: "Opened 1 research tab." } };
    const goal = "find me ICLMS past papers and open them";
    expect(finishFind(goal, [researched()], "Done")).toMatchObject({ action: { name: "open_workspace" } });
    expect(finishFind(goal, [researched(), opened], "Opened them")).toBeNull();
    expect(finishFind(GOAL, [researched()], "Try https://www.iclms.ac.uk/")).toBeNull();
    expect(finishFind("what is the ICLMS test", [researched()], "It's a maths test.")).toBeNull();
  });

  it("turns links in Bodi's chat replies into safe, readable links", () => {
    const parts = splitLinks("Try these:\n• PMT: https://www.physicsandmathstutor.com/chemistry-revision/a-level-aqa/. Good luck");
    expect(parts.map((p) => p.href ?? null)).toEqual([null, "https://www.physicsandmathstutor.com/chemistry-revision/a-level-aqa/", null]);
    expect(parts[2].text).toBe(". Good luck");
    expect(linkLabel("https://www.physicsandmathstutor.com/chemistry-revision/a-level-aqa/")).toBe("physicsandmathstutor.com/chemistry-revision/a-l…");
    expect(splitLinks("javascript:alert(1) and <b>hi</b>").every((p) => !p.href)).toBe(true);
});
});
