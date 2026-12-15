import test from "node:test";
import assert from "node:assert/strict";
import { sendToBodi } from "../shared/runtime.js";

test("messages survive a disconnected extension without replaying commands", async (t) => {
  t.after(() => { delete globalThis.chrome; });
  const request = { type: "session-event", eventType: "session_stopped" };
  let attempts = 0;
  globalThis.chrome = { runtime: { id: "test", sendMessage() {
    attempts++;
    throw new Error("Extension context invalidated.");
  } } };
  assert.equal((await sendToBodi(request)).error, "disconnected");
  assert.equal(attempts, 1);
  delete chrome.runtime.id;
  assert.equal((await sendToBodi(request)).ok, false);
  assert.equal(attempts, 1);
  chrome.runtime = { id: "new", sendMessage: async msg => ({ ok: true, data: msg.type }) };
  assert.deepEqual(await sendToBodi(request), { ok: true, data: request.type });
});
