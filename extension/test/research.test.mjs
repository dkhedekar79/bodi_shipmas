import { test } from "node:test";
import assert from "node:assert/strict";
import { research, previewPage } from "../lib/research.js";

/** A fake Chrome whose pages answer each reader by name. Records every tab opened and closed. */
function fakeChrome(answers) {
  const created = [], removed = [];
  let next = 1;
  globalThis.chrome = {
    tabs: {
      create: async ({ url, active }) => { const t = { id: next++, url, active }; created.push(t); return t; },
      get: async (id) => ({ id, status: "complete", url: created.find((t) => t.id === id)?.url }),
      remove: async (id) => { removed.push(id); },
    },
    scripting: {
      executeScript: async ({ func }) => {
        const answer = answers[func.name];
        if (answer instanceof Error) throw answer;
        return [{ result: answer ?? null }];
      },
    },
  };
  return { created, removed };
}

const RESULT = { title: "ICLMS specimen paper", url: "https://www.iclms.ac.uk/paper.pdf", snippet: "Official" };

test("research reads DuckDuckGo results in a background tab and closes it", async () => {
  const t = fakeChrome({ readDuckDuckGoResults: { results: [RESULT] } });
  const r = await research("ICLMS admissions test past papers");
  assert.equal(r.ok, true);
  assert.equal(r.engine, "duckduckgo");
  assert.deepEqual(r.results, [RESULT]);
  assert.equal(t.created.length, 1);
  assert.equal(t.created[0].active, false);
  assert.deepEqual(t.removed, [1]);
});

test("research falls back to Bing when DuckDuckGo comes back empty", async () => {
  const t = fakeChrome({ readDuckDuckGoResults: { results: [] }, readBingResults: { results: [RESULT] } });
  const r = await research("ICLMS past papers");
  assert.equal(r.engine, "bing");
  assert.match(t.created[1].url, /^https:\/\/www\.bing\.com\/search\?q=ICLMS%20past%20papers/);
  assert.deepEqual(t.removed, [1, 2]);
});

test("research reports failure and still closes every tab when pages can't be read", async () => {
  const t = fakeChrome({ readDuckDuckGoResults: new Error("blocked"), readBingResults: { results: [] } });
  const r = await research("anything");
  assert.equal(r.ok, false);
  assert.match(r.error, /empty or was blocked/);
  assert.deepEqual(t.removed, [1, 2]);
  assert.equal((await research("  ")).error, "query required");
});

test("preview_page reads a page and closes it; PDF links are reported without opening a tab", async () => {
  const t = fakeChrome({ readPreview: { pdf: false, title: "ICLMS admissions", description: "", text: "Specimen papers", links: [], pdfLinks: 2, signIn: false } });
  const page = await previewPage("https://www.iclms.ac.uk/admissions");
  assert.equal(page.ok, true);
  assert.equal(page.pdfLinks, 2);
  assert.deepEqual(t.removed, [1]);
  const pdf = await previewPage("https://www.iclms.ac.uk/paper.pdf");
  assert.equal(pdf.pdf, true);
  assert.equal(t.created.length, 1);
});
