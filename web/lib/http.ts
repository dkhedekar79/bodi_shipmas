import { NextResponse } from "next/server";

export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) { super(message || code); }
}

const DEV_ORIGINS = [/^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];

function allowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  const configured = (process.env.ALLOWED_EXTENSION_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (configured.length ? configured.includes(origin) : /^chrome-extension:\/\/[a-p]{32}$/.test(origin)) return origin;
  if (process.env.NODE_ENV !== "production" && DEV_ORIGINS.some((r) => r.test(origin))) return origin;
  return null;
}

export function cors(req: Request, res: Response): Response {
  const o = allowedOrigin(req.headers.get("origin"));
  if (o) {
    res.headers.set("Access-Control-Allow-Origin", o);
    res.headers.set("Vary", "Origin");
    res.headers.set("Access-Control-Allow-Headers", "authorization, content-type");
    res.headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.headers.set("Access-Control-Max-Age", "600");
  }
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export function options(req: Request) {
  return cors(req, new Response(null, { status: 204 }));
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export async function readJson(req: Request, maxBytes = 8192): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, "payload_too_large");
  if (!text) return {};
  try {
    const v = JSON.parse(text);
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
    return v as Record<string, unknown>;
  } catch { throw new HttpError(400, "invalid_json"); }
}

export function route(fn: (req: Request) => Promise<Response>) {
  return async (req: Request) => {
    try {
      return cors(req, await fn(req));
    } catch (e) {
      if (e instanceof HttpError) return cors(req, json({ error: e.code, message: e.message }, e.status));
      console.error("route_error", req.method, new URL(req.url).pathname, (e as Error)?.message);
      return cors(req, json({ error: "server_error" }, 500));
    }
  };
}

// Best-effort per-instance rate limiter (serverless instances do not share it).
const buckets: Map<string, { n: number; reset: number }> =
  ((globalThis as any).__rl ||= new Map());
export function rateLimit(req: Request, key: string, limit: number, windowMs: number) {
  const ip = (req.headers.get("x-forwarded-for") || "local").split(",")[0].trim();
  const k = `${key}:${ip}`;
  const now = Date.now();
  const b = buckets.get(k);
  if (!b || b.reset < now) { buckets.set(k, { n: 1, reset: now + windowMs }); return; }
  if (++b.n > limit) throw new HttpError(429, "rate_limited");
}
