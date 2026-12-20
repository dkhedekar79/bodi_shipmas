import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeClosures, runAgent } from "../lib/agent.js";

function fakeChrome(t, tabs) {
  const removed = [];
  globalThis.chrome = {
    tabs: {
      query: async () => tabs,
      get: async (id) => tabs.find((x) => x.id === id) ?? Promise.reject(new Error("no tab")),
      remove: async (ids) => { removed.push(...ids); },
    },
    storage: { local: { get: async () => ({}), set: async () => {} }, session: { get: async () => ({}), set: async () => {} } },
    runtime: { getURL: (p) => p },
  };
  t.after(() => { delete globalThis.chrome; });
  return removed;
}
const TABS = [
  { id: 1, title: "Shorts", url: "https://www.youtube.com/shorts/x", windowId: 1 },
  { id: 2, title: "Notes", url: "https://docs.google.com/a", windowId: 1 },
  { id: 3, title: "Notes", url: "https://docs.google.com/a", windowId: 1 },
];

test("two close_tabs in one turn become one question", () => {
  const a = [{ id: "a", name: "close_tabs", args: { tabIds: [1] } }, { id: "b", name: "list_tabs", args: {} }, { id: "c", name: "close_tabs", args: { tabIds: [3, 1] } }];
  const m = mergeClosures(a);
  assert.deepEqual(m[0].args.tabIds, [1, 3]);
  assert.equal(m[2].mergedInto, m[0]);
  assert.equal(m[1], a[1]);
});

test("no answer is reported as unanswered, not no, and isn't asked twice", async (t) => {
  const removed = fakeChrome(t, TABS);
  const { makeTools } = await import("../lib/tools.js");
  let asked = 0, publicText = "";
  const tools = makeTools({ confirm: async (_text, o) => { asked++; publicText = o.publicText; return "unanswered"; } });
  const r = await tools.close_tabs({ tabIds: [1, 3] });
  assert.equal(r.ok, false);
  assert.equal(r.unanswered, true);
  assert.doesNotMatch(r.error, /said no|pressed Keep/);
  assert.doesNotMatch(publicText, /Shorts|Notes/, "other sites only see site names");
  assert.match(publicText, /youtube\.com/);
  const again = await tools.close_tabs({ tabIds: [2] });
  assert.equal(again.unanswered, true);
  assert.equal(asked, 1);
  assert.deepEqual(removed, []);
});

test("yes closes the tabs and no keeps them", async (t) => {
  const removed = fakeChrome(t, TABS);
  const { makeTools } = await import("../lib/tools.js");
  assert.equal((await makeTools({ confirm: async () => "no" }).close_tabs({ tabIds: [1] })).declined, true);
  assert.equal((await makeTools({ confirm: async () => "yes" }).close_tabs({ tabIds: [1, 3] })).ok, true);
  assert.deepEqual(removed, [1, 3]);
});

test("a merged closure asks once in the agent loop", async () => {
  let calls = 0, turn = 0;
  const tools = { close_tabs: async ({ tabIds }) => { calls++; return { ok: true, summary: `Closed ${tabIds.length} tabs.` }; } };
  const step = async () => turn++ ? { done: true, reply: "ok" } : { actions: [{ id: "a", name: "close_tabs", args: { tabIds: [1] } }, { id: "b", name: "close_tabs", args: { tabIds: [2] } }] };
  const r = await runAgent("clear tabs", { token: "t", tools, step });
  assert.equal(calls, 1);
  assert.equal(r.steps[0].summary, "Closed 2 tabs.");
  assert.equal(r.steps[1].ok, true);
});
