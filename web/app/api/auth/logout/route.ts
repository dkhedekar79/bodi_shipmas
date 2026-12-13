import { json, route } from "@/lib/http";
import { endLogin } from "@/lib/accounts";

export const POST = route(async (req) => endLogin(req, json({ ok: true })));
