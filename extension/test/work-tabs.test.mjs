import assert from "node:assert/strict";
import test from "node:test";
import { returnToWork } from "../lib/work-tabs.js";

const distraction = { id: 1, windowId: 1, url: "https://example.com/distraction" };
const documentTab = { id: 2, windowId: 2, url: "https://docs.google.com/document/d/example" };

function fixture(...open) {
  const actions = [];
  const tabs = {
    get: async id => open.find(tab => tab.id === id) || Promise.reject(new Error("Tab closed")),
    update: async (id, options) => { actions.push(["activate", id, options]); },
    remove: async id => { actions.push(["close", id]); },
    create: async options => { actions.push(["open", options]); },
  };
  const windows = { update: async (id, options) => { actions.push(["focus", id, options]); } };
  return { tabs, windows, actions };
}

test("activates the working tab and its window before closing the distraction", async () => {
  const chrome = fixture(distraction, documentTab);
  assert.equal(await returnToWork(chrome, distraction, [documentTab]), true);
  assert.deepEqual(chrome.actions, [["activate", 2, { active: true }], ["focus", 2, { focused: true }], ["close", 1]]);
});

test("restores the working page when the user navigated away in the same tab", async () => {
  const chrome = fixture(distraction);
  await returnToWork(chrome, distraction, [{ id: 1, url: documentTab.url }]);
  assert.deepEqual(chrome.actions, [["open", { windowId: 1, active: true, url: documentTab.url }], ["close", 1]]);
});

test("does not close a tab that navigated after the user clicked", async () => {
  const chrome = fixture({ ...distraction, url: documentTab.url }, documentTab);
  assert.equal(await returnToWork(chrome, distraction, [documentTab]), false);
  assert.deepEqual(chrome.actions, []);
});

test("opens a fresh tab when the remembered working tab is gone", async () => {
  const chrome = fixture(distraction);
  await returnToWork(chrome, distraction, [documentTab]);
  assert.deepEqual(chrome.actions, [["open", { windowId: 1, active: true }], ["close", 1]]);
});
