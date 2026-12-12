# Bodi web + API (Developer 1)

Next.js 16 app: public landing, guest timer, dashboard, simulated demo, and the shared API contract v1.0.

## Deploy (Vercel)
- Root directory: `web`
- Env vars (server only, never `NEXT_PUBLIC_`):
  - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` — run `supabase/schema.sql` first. Without them the API falls back to in-memory storage (degraded: not shared between serverless instances).
  - `AI_API_KEY`, `AI_BASE_URL` (OpenAI-compatible, e.g. Nebius), `AI_MODEL` — optional; otherwise rule-based planner.
  - `LINQ_API_KEY`, `LINQ_WEBHOOK_SECRET`, `LIVE_MESSAGING=true`, `PREVERIFIED_PHONES=+44...` — optional; otherwise texts are simulated and labelled.
  - `ALLOWED_EXTENSION_ORIGINS=chrome-extension://<id>` — optional; defaults to any chrome-extension origin (bearer tokens are the real auth).
- Extension ZIP goes in `public/downloads/bodi-extension.zip`.

## API
See the handoff contract. Extra routes added (no contract changes): `GET /api/status`, `POST /api/plan` (web bearer, `{text}` → proposed command), `POST /api/disconnect` (revoke extension).

Tokens: `bw_…` web, `be_…` extension; 256-bit, stored as SHA-256 hashes. Pairing codes: 128-bit, 26 chars (dashes optional), 5 min, single use.
