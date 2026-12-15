import { approveDesktop } from "@/lib/desktop";
import { json, rateLimit, readJson, route } from "@/lib/http";

export const POST = route(async (req) => {
  rateLimit(req, "desktop-link", 10, 60_000);
  const { challenge } = await readJson(req, 1024);
  await approveDesktop(req, challenge);
  return json({ linked: true }, 201);
});
