import { db } from "@/lib/db";
import { json, route, rateLimit, options } from "@/lib/http";
import { userFromRequest, workspace } from "@/lib/accounts";
import { authenticate } from "@/lib/core";
import { buildBlocks, buildStats, HISTORY_TYPES } from "@/lib/history";

export const OPTIONS = options;

// The signed-in user's focus history: every lock-in across their workspaces, newest first, plus stats.
export const GET = route(async (req) => {
  rateLimit(req, "history", 120, 60_000);
  // The website uses its login cookie; the extension's floating Bodi uses its bearer token for its own session.
  const user = await userFromRequest(req);
  const [live, ids] = user
    ? await Promise.all([workspace(user), db().sessionIdsForUser(user.id)])
    : await authenticate(req).then((a) => [a.session, [a.session.id]] as [typeof a.session, string[]]);
  const since = new Date(Date.now() - 365 * 86400_000).toISOString();
  const sessionIds = ids.length ? ids : [live.id];
  // Measured activity arrives about once a minute, so it gets its own window and doesn't crowd out session events.
  const [events, activity] = await Promise.all([
    db().eventsForSessions(sessionIds, HISTORY_TYPES, since, 1000),
    db().eventsForSessions(sessionIds, ["activity"], new Date(Date.now() - 30 * 86400_000).toISOString(), 4000),
  ]);
  const tz = Number(new URL(req.url).searchParams.get("tz"));
  const blocks = buildBlocks([...events, ...activity], Date.now(), { status: live.status, task: live.task });
  return json({ blocks: blocks.slice(0, 200), stats: buildStats(blocks, Date.now(), Number.isFinite(tz) && Math.abs(tz) <= 840 ? tz : 0) });
});
