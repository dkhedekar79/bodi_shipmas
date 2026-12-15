// Context-aware site judging: is this page part of the user's current task?
// Pure and DOM-free (unit-tested). Inputs come from content/context.js; nothing here leaves the device.
//
// Two kinds of evidence:
//  - What the page is about: title, search query, video channel, headings, description,
//    compared with the session task (keyword overlap + a few subject expansions).
//  - How it's being used: Shorts/Reels/feeds, rapid switching between videos, fast
//    scrolling without typing, entertainment cues.
// Verdicts: "on_task" (leave alone), "unsure" (gentle in-page question), "off_task" (block during focus).

export const SOFT_DISTRACTING = ["youtube.com", "tiktok.com", "instagram.com", "x.com", "twitter.com", "reddit.com", "facebook.com", "netflix.com", "twitch.tv", "pinterest.com", "snapchat.com", "9gag.com", "primevideo.com", "disneyplus.com"];
export const PRODUCTIVE = ["docs.google.com", "sheets.google.com", "slides.google.com", "drive.google.com", "classroom.google.com", "scholar.google.com", "wikipedia.org", "khanacademy.org", "github.com", "stackoverflow.com", "notion.so", "overleaf.com", "quizlet.com", "bbc.co.uk", "coursera.org", "edx.org", "desmos.com", "wolframalpha.com", "chatgpt.com", "claude.ai", "bodi-shipmas.vercel.app", "office.com", "canva.com", "figma.com", "seneca.ac.uk", "savemyexams.com", "physicsandmathstutor.com", "mathsgenie.co.uk", "corbettmaths.com"];

const STOP = new Set("a an and the of for to in on at by with my your our me i we is are be do doing work working on study studying revise revising revision start starting finish finishing homework task essay project session minute minutes min mins hour hours some about from into this that it its as or".split(" "));
// Words that suggest learning content, used only together with some task overlap or an education site.
const EDU = ["lecture", "tutorial", "explained", "explanation", "revision", "revise", "lesson", "course", "crash course", "how to", "introduction", "intro to", "notes", "exam", "gcse", "a level", "a-level", "ib ", "sat ", "ap ", "past paper", "worked example", "practice", "chapter", "summary", "analysis", "documentary", "study with me", "khan academy", "mit opencourseware", "professor", "university", "class"];
const FUN = ["prank", "funny", "reaction", "reacts", "meme", "memes", "highlights", "compilation", "gameplay", "let's play", "vlog", "trailer", "asmr", "tiktok", "shorts", "fails", "unboxing", "mukbang", "challenge", "drama", "gossip", "top 10", "try not to laugh", "minecraft", "fortnite", "roblox", "music video", "official video", "lyrics", "stream highlights", "edit"];
// A few subject expansions so "history essay" also matches "french revolution" videos, etc.
const SUBJECTS = {
  history: ["war", "revolution", "empire", "century", "king", "queen", "dynasty", "ancient", "medieval", "cold war", "ww1", "ww2", "treaty", "civil rights"],
  math: ["maths", "mathematics", "algebra", "calculus", "geometry", "trigonometry", "equation", "integral", "derivative", "probability", "statistics", "matrix", "vectors"],
  maths: ["math", "mathematics", "algebra", "calculus", "geometry", "trigonometry", "equation", "integral", "derivative", "probability", "statistics"],
  physics: ["force", "energy", "motion", "quantum", "electricity", "magnetism", "waves", "momentum", "newton", "circuit"],
  chemistry: ["chemical", "reaction", "molecule", "atom", "organic", "bonding", "periodic", "acid", "titration", "mole"],
  biology: ["cell", "dna", "genetics", "evolution", "ecology", "enzyme", "photosynthesis", "respiration", "anatomy", "protein"],
  english: ["poem", "poetry", "novel", "shakespeare", "macbeth", "literature", "grammar", "language", "analysis", "quote"],
  geography: ["climate", "river", "population", "urban", "rainforest", "tectonic", "volcano", "earthquake", "coast"],
  code: ["programming", "javascript", "python", "react", "typescript", "api", "debug", "tutorial", "coding", "developer", "css", "html", "git"],
  coding: ["programming", "javascript", "python", "react", "typescript", "api", "debug", "coding", "developer", "css", "html", "git"],
  economics: ["market", "inflation", "supply", "demand", "gdp", "macroeconomics", "microeconomics", "monetary", "fiscal"],
  french: ["français", "francais", "conjugation", "vocabulary", "verbs"],
  spanish: ["español", "espanol", "conjugation", "vocabulary", "verbs"],
  essay: [],
};

export function stem(w) {
  return w.replace(/(ing|ed|es|s)$/, "").replace(/'$/, "");
}
export function tokens(text) {
  return String(text || "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\s'-]/gu, " ").split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w));
}
export function taskKeywords(task, outline = []) {
  const base = tokens([task, ...(outline || [])].join(" "));
  const out = new Set(base.map(stem));
  for (const w of base) for (const extra of SUBJECTS[w] || []) out.add(stem(extra));
  return out;
}

export function domainOf(host) { return String(host || "").toLowerCase().replace(/^www\./, "").replace(/^m\./, ""); }
export const matches = (host, list) => list.find((d) => host === d || host.endsWith("." + d)) || null;

/** Shorts are blocked during focus out of the box; the rest of YouTube is judged against the task. */
export const DEFAULT_BLOCK = ["youtube.com/shorts"];

/**
 * A user list entry is a domain ("tiktok.com") or a domain plus a path ("youtube.com/shorts").
 * Domains cover their subdomains; a path covers itself and everything below it.
 */
export function listMatch(host, path, list) {
  const h = domainOf(host);
  const p = String(path || "/").split("?")[0].toLowerCase();
  return (list || []).find((entry) => {
    const slash = entry.indexOf("/");
    const d = slash < 0 ? entry : entry.slice(0, slash);
    const under = slash < 0 ? "" : entry.slice(slash).replace(/\/+$/, "");
    if (!(h === d || h.endsWith("." + d))) return false;
    return !under || p === under || p.startsWith(under + "/");
  }) || null;
}

const DOMAIN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
/** Turn typed text (one site per line, URLs welcome) into clean list entries. */
export function cleanList(text) {
  const items = Array.isArray(text) ? text : String(text || "").split(/[\s,]+/);
  return [...new Set(items.map((line) => {
    const raw = String(line).trim().toLowerCase();
    if (!raw) return "";
    let url;
    try { url = new URL(raw.includes("://") ? raw : "https://" + raw); } catch { return ""; }
    const host = url.hostname.replace(/^www\./, "").replace(/^m\./, "");
    if (!DOMAIN.test(host)) return "";
    const path = url.pathname.replace(/\/+$/, "").slice(0, 80);
    return path ? host + path : host;
  }).filter(Boolean))].slice(0, 200);
}

/**
 * @param {object} page   { host, kind, title, query, channel, headings, description }
 *   kind: "video" | "shorts" | "feed" | "search" | "article" | "other"
 * @param {object} behaviour { dwellSec, scrollScreensPerMin, clicks, keys, pagesLast3Min, shortDwellsLast3Min }
 * @param {object} ctx { task, outline, alwaysAllow, alwaysBlock, sessionAllow }
 */
export function judgePage(page, behaviour = {}, ctx = {}) {
  const host = domainOf(page.host);
  const reasons = [];
  const userAllow = listMatch(host, page.path, [...(ctx.alwaysAllow || []), ...(ctx.sessionAllow || [])]);
  if (userAllow) return { verdict: "on_task", score: 0, relevance: 1, reasons: [`You allowed ${userAllow}`], source: "you" };
  const userBlock = listMatch(host, page.path, ctx.alwaysBlock || []);
  if (userBlock) return { verdict: "off_task", score: 1, relevance: 0, reasons: [`${userBlock} is on your always-block list`], source: "you" };

  const productive = matches(host, PRODUCTIVE);
  const soft = matches(host, SOFT_DISTRACTING);
  if (productive && page.kind !== "shorts" && page.kind !== "feed") return { verdict: "on_task", score: 0, relevance: 0.8, reasons: [`${productive} is a work or study site`], source: "rules" };
  if (!soft) return { verdict: "on_task", score: 0, relevance: 0.5, reasons: ["Not a usual distraction site"], source: "rules" };

  // Relevance to the task
  const kw = taskKeywords(ctx.task, ctx.outline);
  const fields = [[page.title, 1], [page.query, 1], [page.channel, 0.6], [page.headings, 0.7], [page.description, 0.5]];
  const hits = new Set();
  let rel = 0;
  for (const [text, wgt] of fields) {
    const words = new Set(tokens(text).map(stem));
    let n = 0;
    for (const k of kw) if (words.has(k)) { n++; hits.add(k); }
    rel += Math.min(1, n / 2) * wgt;
  }
  const lower = [page.title, page.query, page.channel, page.headings, page.description].filter(Boolean).join(" ").toLowerCase();
  const edu = EDU.find((w) => lower.includes(w));
  const fun = FUN.find((w) => lower.includes(w));
  let relevance = Math.min(1, rel / 1.5);
  if (edu && (hits.size || /khan|crash course|opencourseware|study with me/.test(lower))) relevance = Math.min(1, relevance + 0.3);
  if (hits.size) reasons.push(`Matches your task: “${[...hits].slice(0, 3).join(", ")}”`);
  if (edu && relevance > 0) reasons.push(`Looks educational (“${edu.trim()}”)`);

  // Distraction behaviour
  let score = 0.25; // it's a usual distraction site
  if (page.kind === "shorts") { score += 0.5; reasons.push("Short-form video feed"); }
  if (page.kind === "feed") { score += 0.35; reasons.push("Browsing a feed, not something specific"); }
  if ((behaviour.shortDwellsLast3Min || 0) >= 3) { score += 0.3; reasons.push(`${behaviour.shortDwellsLast3Min} videos or pages in 3 minutes`); }
  if ((behaviour.scrollScreensPerMin || 0) >= 12 && (behaviour.keys || 0) < 5) { score += 0.2; reasons.push("Fast scrolling"); }
  if (fun && relevance < 0.5) { score += 0.2; reasons.push(`Entertainment cue (“${fun}”)`); }
  if (page.kind === "search" && relevance >= 0.3) score -= 0.2;
  if (!hits.size && page.kind === "video") reasons.push(`Nothing in it matches “${ctx.task || "your task"}”`);
  score = Math.max(0, Math.min(1, score - relevance * 0.6));

  let verdict;
  if (page.kind === "shorts" && relevance < 0.8) verdict = "off_task";
  else if (relevance >= 0.5 && score < 0.5) verdict = "on_task";
  else if (score >= 0.5) verdict = "off_task";
  else if (relevance < 0.2 && (page.kind === "video" || page.kind === "feed")) verdict = (behaviour.dwellSec || 0) >= 20 ? "off_task" : "unsure";
  else verdict = "unsure";
  return { verdict, score: Math.round(score * 100) / 100, relevance: Math.round(relevance * 100) / 100, reasons: reasons.slice(0, 4), source: "rules" };
}
