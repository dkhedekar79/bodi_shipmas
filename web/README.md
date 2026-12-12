# Bodi web + API (Developer 1)

Next.js 16 app: public landing, guest timer, dashboard, simulated demo, and the shared API contract v1.0.

## Deploy (Netlify)
- Repo-root `netlify.toml` sets base `web`, `npm run build`, publish `.next`; Netlify's Next.js adapter is automatic. Its `ignore` rule skips builds when `web/` is unchanged, so a config-only push needs "Trigger deploy → Deploy site" in Netlify.
- (Vercel also works: Root Directory `web`, see `web/vercel.json`.)
- Env vars (server only, never `NEXT_PUBLIC_`):
  - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` — run `supabase/schema.sql` first. Without them the API falls back to in-memory storage (degraded: not shared between serverless instances).
  - `NEBIUS_API_KEY`, `NEBIUS_MODEL_ID` — optional; the planner runs on an open model via Nebius Token Factory. Otherwise a rule-based planner runs and every result is labelled *Simulated*.
  - `LINQ_API_KEY`, `LINQ_WEBHOOK_SECRET`, `LIVE_MESSAGING=true`, `PREVERIFIED_PHONES=+44...` — optional; otherwise texts are simulated and labelled.
  - `ALLOWED_EXTENSION_ORIGINS=chrome-extension://<id>` — optional; defaults to any chrome-extension origin (bearer tokens are the real auth).
- Extension ZIP goes in `public/downloads/bodi-extension.zip`.

## API
See the handoff contract. Extra routes added (no contract changes): `GET /api/status`, `POST /api/plan` (web bearer, `{text}` → proposed command), `POST /api/disconnect` (revoke extension).

Tokens: `bw_…` web, `be_…` extension; 256-bit, stored as SHA-256 hashes. Pairing codes: 128-bit, 26 chars (dashes optional), 5 min, single use.

## Nebius Power-Up: open-model planner

The core "text Bodi to start" feature turns one sentence into a validated plan (`setup_workspace`, `start_focus`, `start_break`, `stop_focus`) using an open model on **Nebius Token Factory** (`https://api.tokenfactory.nebius.com/v1/chat/completions`).

- Server only: `lib/nebius.ts` reads `NEBIUS_API_KEY` and `NEBIUS_MODEL_ID`; nothing reaches the browser.
- Every model output is parsed and validated (command type, 1–90 min, URL allowlist, max 6 outline items). Malformed output is rejected and the request falls back to the rule-based planner, labelled *Simulated*.
- Live results show the **model name reported by the API**, **measured latency**, and **token counts only from the API `usage` field**. If the API omits usage, the UI says so; tokens are never estimated.
- Public no-login demo: the "One sentence in, a focus plan out" section, backed by `POST /api/demo/plan` (rate limited, plans only, queues nothing).

### Bodi agent: text it anything
`POST /api/agent` (extension bearer) runs one turn of a tool-calling loop on the same Nebius model: the extension sends `{goal, steps}` (the actions it already ran with their results), the server returns the next allow-listed Chrome actions or a final reply. The loop is driven by the extension, so there is no server state and no long-running function. Tools and validation live in `lib/agent-tools.ts` (25 tools: tabs, groups, search, new Docs/Sheets/Slides, block/allow sites, reminders, focus timer…); `close_tabs` is confirmed on the laptop; 12 actions max per request; invalid calls go back to the model as errors. Without a key (or on failure before any step) a deterministic rule agent handles common requests, labelled *Simulated*.
Entry points: the extension popup's "Ask Bodi" box, the website's Web control "Do it" button and inbound texts (Linq webhook queues an `agent_task` command). The extension posts the summary to `POST /api/agent/reply`, which adds it to the feed and texts it back for SMS requests. E2E: `extension/scripts/e2e-agent.mjs` (fake Nebius server, real Chromium).

### Run it
```bash
cd web
npm install
npm run demo          # http://localhost:3000/#open-model  (simulated unless NEBIUS_* are set)
npm test              # offline tests, Nebius mocked
```
Live mode: put `NEBIUS_API_KEY` and `NEBIUS_MODEL_ID` in `.env.local` (or Netlify/Vercel env) and restart. `GET /api/status` then reports `"aiPlanner":"nebius"`.

### Verify real token usage
1. Run one plan in the demo and note the model, latency and token count on the badge.
2. Open the Nebius Token Factory console, go to usage/billing for the same API key, and confirm a request for that model at that time with matching prompt/completion tokens.
3. Or call `curl -s -XPOST localhost:3000/api/demo/plan -H 'content-type: application/json' -d '{"text":"Start my history essay for 25 minutes"}'` and read `telemetry` (`model`, `latencyMs`, `promptTokens`, `completionTokens`, `totalTokens`).
