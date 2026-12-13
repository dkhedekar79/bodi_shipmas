import { db } from "@/lib/db";
import { json, route, rateLimit } from "@/lib/http";
import { requireUser, workspace } from "@/lib/accounts";
import { buildBlocks, buildStats, HISTORY_TYPES } from "@/lib/history";

// The signed-in user's focus history: every lock-in across their workspaces, newest first, plus stats.
export const GET = route(async (req) => {
  rateLimit(req, "history", 120, 60_000);
  const user = await requireUser(req);
  const live = await workspace(user);
  const ids = await db().sessionIdsForUser(user.id);
  const since = new Date(Date.now() - 365 * 86400_000).toISOString();
  const events = await db().eventsForSessions(ids.length ? ids : [live.id], HISTORY_TYPES, since, 1000);
  const tz = Number(new URL(req.url).searchParams.get("tz"));
  const blocks = buildBlocks(events, Date.now(), { status: live.status, task: live.task });
  return json({ blocks: blocks.slice(0, 200), stats: buildStats(blocks, Date.now(), Number.isFinite(tz) && Math.abs(tz) <= 840 ? tz : 0) });
});
