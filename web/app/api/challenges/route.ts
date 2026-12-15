import { publicUser, renewLogin, requireUser } from "@/lib/accounts";
import { newPairingCode } from "@/lib/auth";
import { rankGroups } from "@/lib/challenge-board";
import { normalizeChallengeCode } from "@/lib/challenges";
import { db } from "@/lib/db";
import { HttpError, json, rateLimit, readJson, route } from "@/lib/http";

export const GET = route(async (req) => {
  rateLimit(req, "challenges-read", 240, 60_000);
  const user = await requireUser(req);
  return renewLogin(req, json({ user: publicUser(user), groups: await rankGroups(await db().listChallenges(user.id)) }));
});

export const POST = route(async (req) => {
  const user = await requireUser(req);
  rateLimit(req, `challenges-write:${user.id}`, 20, 60_000);
  const body = await readJson(req, 1024);
  if (body.action === "join") {
    const code = normalizeChallengeCode(body.code);
    if (!code) throw new HttpError(400, "invalid_invite", "Enter the 12-character invite code.");
    const id = await db().joinChallenge(user.id, code);
    if (!id) throw new HttpError(404, "invite_not_found", "That invite code didn’t match a group. Check it and try again.");
    return json({ id });
  }

  if (body.action !== "create") throw new HttpError(400, "invalid_action");
  const name = typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim() : "";
  if (!name || name.length > 60 || /[\u0000-\u001f\u007f]/.test(name)) {
    throw new HttpError(400, "invalid_group_name", "Enter a group name between 1 and 60 characters.");
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = newPairingCode().replaceAll("-", "").slice(0, 12);
    const id = await db().createChallenge(user.id, name, code);
    if (id) return json({ id }, 201);
  }
  throw new HttpError(503, "invite_unavailable", "Couldn’t make an invite code. Try creating the group again.");
});
