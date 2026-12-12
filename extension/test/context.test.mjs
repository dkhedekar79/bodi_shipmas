import { test } from "node:test";
import assert from "node:assert/strict";
import { judgePage, taskKeywords } from "../lib/context.js";

const ctx = { task: "History essay on the French Revolution", outline: ["Introduction", "Evidence"] };
const yt = (o) => ({ host: "www.youtube.com", kind: "video", ...o });

test("task keywords include subject expansions", () => {
  const k = taskKeywords("History essay");
  assert.ok(k.has("history") && k.has("revolution") && k.has("war"));
});

test("a revision video on the task is on task", () => {
  const r = judgePage(yt({ title: "The French Revolution explained | Crash Course World History", channel: "CrashCourse" }), { dwellSec: 120 }, ctx);
  assert.equal(r.verdict, "on_task", JSON.stringify(r));
  assert.ok(r.reasons.some((x) => x.startsWith("Matches your task")));
});

test("a searched topic counts", () => {
  const r = judgePage({ host: "youtube.com", kind: "search", query: "causes of the french revolution" }, {}, ctx);
  assert.equal(r.verdict, "on_task", JSON.stringify(r));
});

test("Shorts are off task", () => {
  assert.equal(judgePage(yt({ kind: "shorts", title: "lol" }), {}, ctx).verdict, "off_task");
});

test("a random funny video after a while is off task, with reasons", () => {
  const r = judgePage(yt({ title: "Try not to laugh compilation #47", channel: "FunnyClips" }), { dwellSec: 40 }, ctx);
  assert.equal(r.verdict, "off_task", JSON.stringify(r));
  assert.ok(r.reasons.length >= 1);
});

test("an unrelated video just opened is only 'unsure'", () => {
  assert.equal(judgePage(yt({ title: "Morning routine", channel: "Someone" }), { dwellSec: 5 }, ctx).verdict, "unsure");
});

test("rapid switching flips even a mildly related video", () => {
  const r = judgePage(yt({ title: "Napoleon edit", channel: "x" }), { dwellSec: 10, shortDwellsLast3Min: 5, scrollScreensPerMin: 20 }, ctx);
  assert.equal(r.verdict, "off_task", JSON.stringify(r));
});

test("feeds are off task", () => {
  assert.equal(judgePage({ host: "www.instagram.com", kind: "feed", title: "Instagram" }, { scrollScreensPerMin: 15 }, ctx).verdict, "off_task");
});

test("work sites and unknown sites are fine", () => {
  assert.equal(judgePage({ host: "docs.google.com", kind: "other", title: "Essay" }, {}, ctx).verdict, "on_task");
  assert.equal(judgePage({ host: "someblog.dev", kind: "article", title: "x" }, {}, ctx).verdict, "on_task");
});

test("user overrides win", () => {
  assert.equal(judgePage(yt({ kind: "shorts" }), {}, { ...ctx, sessionAllow: ["youtube.com"] }).verdict, "on_task");
  assert.equal(judgePage({ host: "docs.google.com", kind: "other" }, {}, { ...ctx, alwaysBlock: ["docs.google.com"] }).verdict, "off_task");
});
