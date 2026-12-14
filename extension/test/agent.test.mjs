import { test } from "node:test";
import assert from "node:assert/strict";
import { runAgent, runTool, takeImage } from "../lib/agent.js";

test("a stuck tool times out instead of freezing the agent", async () => {
  const tools = { scroll_page: () => new Promise(() => {}) };
  const r = await runTool(tools, { name: "scroll_page", args: {} }, { default: 30 });
  assert.equal(r.ok, false);
  assert.equal(r.timedOut, true);
});

test("tool errors and unknown tools become results, never throws", async () => {
  assert.match((await runTool({ boom: () => { throw new Error("nope"); } }, { name: "boom" })).error, /nope/);
  assert.match((await runTool({}, { name: "teleport" })).error, /can't do that yet/);
  assert.equal((await runTool({}, { name: "x", rejected: "bad args" })).error, "bad args");
});

test("close_tabs gets a longer deadline for the user's answer", async () => {
  let fired = false;
  const tools = { close_tabs: () => new Promise((r) => setTimeout(() => { fired = true; r({ ok: true }); }, 40)) };
  const r = await runTool(tools, { name: "close_tabs" }, { default: 10, close_tabs: 200 });
  assert.equal(r.ok, true);
  assert.equal(fired, true);
});

test("takeImage moves the picture out of the step result without mutating it", () => {
  const original = { ok: true, summary: "Took a screenshot.", image: { mime: "image/jpeg", data: "QUJD" } };
  const { result, image } = takeImage(original);
  assert.deepEqual(image, { mime: "image/jpeg", data: "QUJD" });
  assert.equal(result.image, undefined);
  assert.equal(result.screenshot, "attached to this turn");
  assert.ok(original.image, "input untouched");
  assert.deepEqual(takeImage({ ok: true }), { result: { ok: true }, image: null });
});

test("a screenshot is sent with the next server call only, then dropped", async () => {
  const calls = [];
  const replies = [
    { done: false, engine: "elevenlabs", simulated: false, actions: [{ id: "a1", name: "take_screenshot", args: {} }] },
    { done: false, engine: "elevenlabs", simulated: false, actions: [{ id: "a2", name: "get_current_tab", args: {} }] },
    { done: true, engine: "elevenlabs", simulated: false, reply: "It shows a chart." },
  ];
  const step = async (_token, body) => { calls.push(structuredClone(body)); return replies.shift(); };
  const tools = {
    take_screenshot: async () => ({ ok: true, summary: "Took a screenshot.", image: { mime: "image/jpeg", data: "QUJD" } }),
    get_current_tab: async () => ({ ok: true, tab: { id: 1 } }),
  };
  const r = await runAgent("what's on screen", { token: "t", tools, source: "popup", step });
  assert.equal(r.reply, "It shows a chart.");
  assert.equal(calls[0].images, undefined);
  assert.deepEqual(calls[1].images, [{ stepId: "a1", mime: "image/jpeg", data: "QUJD" }]);
  assert.equal(calls[2].images, undefined);
  assert.ok(!JSON.stringify(calls[1].steps).includes("QUJD"), "steps never carry image bytes");
});
