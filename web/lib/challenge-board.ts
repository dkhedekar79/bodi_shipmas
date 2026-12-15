import { CHALLENGE_PERIODS, MAX_LOOKBACK_DAYS, memberBlocks, memberStats, periodStart } from "./challenge-score";
import type { Challenge, RankedChallenge } from "./challenges";
import { db } from "./db";
import { HISTORY_TYPES, type FocusBlock } from "./history";

// Every member's history is read for each board refresh; a short cache keeps a busy group cheap.
const CACHE_MS = 10_000;
const cache = new Map<string, { at: number; focusing: boolean; blocks: FocusBlock[] }>();

async function blocksFor(userId: string, focusing: boolean, now: number) {
  const hit = cache.get(userId);
  if (hit && hit.focusing === focusing && now - hit.at < CACHE_MS) return hit.blocks;
  const ids = await db().sessionIdsForUser(userId);
  const since = new Date(now - (MAX_LOOKBACK_DAYS + 1) * 86400_000).toISOString();
  // Measured activity arrives about once a minute, so it gets its own budget (as in /api/history).
  const [events, activity] = ids.length ? await Promise.all([
    db().eventsForSessions(ids, HISTORY_TYPES, since, 1500),
    db().eventsForSessions(ids, ["activity"], since, 5000),
  ]) : [[], []];
  const blocks = memberBlocks([...events, ...activity], focusing, now);
  if (cache.size > 500) cache.clear();
  cache.set(userId, { at: now, focusing, blocks });
  return blocks;
}

/** Adds each member's Focus Score and stats. Task names and sites stay private: only numbers leave. */
export async function rankGroups(groups: Challenge[], now = Date.now()): Promise<RankedChallenge[]> {
  const people = new Map<string, boolean>();
  for (const g of groups) for (const m of g.members) people.set(m.id, (people.get(m.id) ?? false) || m.focusing);
  const blocks = new Map(await Promise.all([...people].map(async ([id, focusing]) => [id, await blocksFor(id, focusing, now)] as const)));
  return groups.map((g) => ({
    ...g,
    members: g.members.map((m) => ({
      ...m,
      stats: Object.fromEntries(CHALLENGE_PERIODS.map((p) => [p, memberStats(blocks.get(m.id) ?? [], periodStart(p, m.joinedAt, now), now)])) as RankedChallenge["members"][number]["stats"],
    })),
  }));
}
