# Bodi web + API (Developer 1)

Next.js 16 app: public landing, guest timer, dashboard, simulated demo, and the shared API contract v1.0.

## Deploy (Netlify)
- Repo-root `netlify.toml` sets base `web`, `npm run build`, publish `.next`; Netlify's Next.js adapter is automatic. Its `ignore` rule skips builds when `web/` is unchanged, so a config-only push needs "Trigger deploy → Deploy site" in Netlify.
- (Vercel also works: Root Directory `web`, see `web/vercel.json`.)
- Env vars (server only, never `NEXT_PUBLIC_`):
  - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` — run `supabase/schema.sql` first. Without them the API falls back to in-memory storage (degraded: not shared between serverless instances).
  - `GROQ_API_KEY` — enables Groq for the website's Plan button and public planner demo. Add it to Production and redeploy.
  - `NEBIUS_API_KEY`, `NEBIUS_MODEL_ID` — enables Nebius Token Factory for the Bodi agent and as backup for the website planner.
  - `LINQ_API_KEY`, `LINQ_WEBHOOK_SECRET`, `LIVE_MESSAGING=true`, `PREVERIFIED_PHONES=+44...` — optional; otherwise texts are simulated and labelled.
  - `ALLOWED_EXTENSION_ORIGINS=chrome-extension://<id>` — optional; defaults to any chrome-extension origin (bearer tokens are the real auth).
- Extension ZIP goes in `public/downloads/bodi-extension.zip`.

## API
See the handoff contract. Extra routes added (no contract changes): `GET /api/status`, `POST /api/plan` (web bearer, `{text}` → proposed command), `POST /api/disconnect` (revoke extension).

Tokens: `bw_…` web, `be_…` extension; 256-bit, stored as SHA-256 hashes. Pairing codes: 128-bit, 26 chars (dashes optional), 5 min, single use.

## Focus planner

The website turns a sentence into a validated focus plan (`setup_workspace`, `start_focus`, `start_break`, `stop_focus`). It uses **Groq** (`openai/gpt-oss-20b`) first when `GROQ_API_KEY` is set, then tries **Nebius Token Factory** if configured. If neither provider returns a usable result, the website labels the result as rule-based.

- Provider keys stay on the server.
- Every model output is parsed and validated (command type, 1–90 min, URL allowlist, max 6 outline items).
- Live results show the **model name reported by the API**, **measured latency**, and **token counts only from the API `usage` field**. If the API omits usage, the UI says so; tokens are never estimated.
- Public no-login demo: the "One sentence in, a focus plan out" section, backed by `POST /api/demo/plan` (rate limited, plans only, queues nothing).

### Bodi agent: text it anything
`POST /api/agent` (extension bearer) runs one turn of a tool-calling loop on the same Nebius model: the extension sends `{goal, steps}` (the actions it already ran with their results), the server returns the next allow-listed Chrome actions or a final reply. The loop is driven by the extension, so there is no server state and no long-running function. Tools and validation live in `lib/agent-tools.ts` (25 tools: tabs, groups, search, new Docs/Sheets/Slides, block/allow sites, reminders, focus timer…); `close_tabs` is confirmed on the laptop; 12 actions max per request; invalid calls go back to the model as errors. Without a key (or on failure before any step) a deterministic rule agent handles common requests, labelled *Simulated*.
Entry points: the extension popup's "Ask Bodi" box, the website's Web control "Do it" button and inbound texts (Linq webhook queues an `agent_task` command). The extension posts the summary to `POST /api/agent/reply`, which adds it to the feed and texts it back for SMS requests. E2E: `extension/scripts/e2e-agent.mjs` (fake Nebius server, real Chromium).

### Run it
```bash
cd web
npm install
npm run demo          # http://localhost:3000/#open-model
npm test              # offline tests with mocked providers
```
Add `GROQ_API_KEY` to `.env.local` for local development or to the deployment environment on Netlify or Vercel. Set `NEBIUS_API_KEY` and `NEBIUS_MODEL_ID` if using Nebius as well. Restart or redeploy after changing environment variables. `GET /api/status` reports the configured website preference as `webPlanner`.

### Verify real token usage
1. Run one plan in the demo and note the model, latency and token count on the badge.
2. Check the usage page in the console for the provider named on the badge.
3. Or call `curl -s -XPOST localhost:3000/api/demo/plan -H 'content-type: application/json' -d '{"text":"Start my history essay for 25 minutes"}'` and read `telemetry` (`model`, `latencyMs`, `promptTokens`, `completionTokens`, `totalTokens`).
