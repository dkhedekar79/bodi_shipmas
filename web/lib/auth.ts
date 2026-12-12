import { createHash, randomBytes, timingSafeEqual } from "crypto";

const B32 = "ABCDEFGHJKMNPQRSTVWXYZ0123456789"; // 32 symbols, no I/L/O/U

export function newToken(prefix: "bw" | "be"): string {
  return `${prefix}_${randomBytes(32).toString("base64url")}`; // 256-bit
}

export function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

/** 128-bit pairing code, shown as 26 base32 chars in groups. */
export function newPairingCode(): string {
  const bytes = randomBytes(16);
  let bits = 0, value = 0, out = "";
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out.match(/.{1,5}/g)!.join("-");
}

export function normalizePairingCode(s: unknown): string | null {
  if (typeof s !== "string" || s.length > 64) return null;
  const n = s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return n.length === 26 ? n : null;
}

export function pairingHash(code: string): string {
  return sha256("pair:" + code.toUpperCase().replace(/[^A-Z0-9]/g, ""));
}

export function phoneInviteHash(code: string): string {
  return sha256("phone:" + code.toUpperCase().replaceAll("-", ""));
}

export function bearer(req: Request): string | null {
  const h = req.headers.get("authorization") || "";
  const m = /^Bearer\s+([A-Za-z0-9_\-]{10,200})$/.exec(h.trim());
  return m ? m[1] : null;
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function sixDigitCode(): string {
  return (randomBytes(4).readUInt32BE(0) % 1_000_000).toString().padStart(6, "0");
}
