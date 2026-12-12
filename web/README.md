# Bodi web + API (Developer 1)

Next.js 16 app: public landing, guest timer, dashboard, simulated demo, and the shared API contract v1.0.

## Deploy (Netlify)
- Repo-root `netlify.toml` sets base `web`, `npm run build`, publish `.next`; Netlify's Next.js adapter is automatic. Its `ignore` rule skips builds when `web/` is unchanged, so a config-only push needs "Trigger deploy → Deploy site" in Netlify.
- (Vercel also works: Root Directory `web`, see `web/vercel.json`.)
- Env vars (server only, never `NEXT_PUBLIC_`):
  - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` — run `supabase/schema.sql` first. Without them the API falls back to in-memory storage (degraded: not shared between serverless instances).
  - `GROQ_API_KEY` — enables Groq for the website's Plan button and public planner demo. Add it to Production and redeploy.
  - `ELEVENLABS_API_KEY`, `ELEVENLABS_AGENT_ID` — together enable ElevenLabs as the first provider for website planning and interactive requests from Chrome.
  - `NEBIUS_API_KEY`, `NEBIUS_MODEL_ID` — enables Nebius Token Factory for the Bodi agent and as backup for the website planner.
  - `LINQ_API_KEY`, `LINQ_WEBHOOK_SECRET`, `LIVE_MESSAGING=true`, `PREVERIFIED_PHONES=+44...` — optional; otherwise texts are simulated and labelled.
  - `ALLOWED_EXTENSION_ORIGINS=chrome-extension://<id>` — optional; defaults to any chrome-extension origin (bearer tokens are the real auth).
- Extension ZIP goes in `public/downloads/bodi-extension.zip`.

## API
See the handoff contract. Extra routes added (no contract changes): `GET /api/status`, `POST /api/plan` (web bearer, `{text}` → proposed command), `POST /api/disconnect` (revoke extension).

Tokens: `bw_…` web, `be_…` extension; 256-bit, stored as SHA-256 hashes. Pairing codes: 128-bit, 26 chars (dashes optional), 5 min, single use.

## Focus planner

The website turns a sentence into a validated focus plan (`setup_workspace`, `start_focus`, `start_break`, `stop_focus`). It tries configured providers in this order: **ElevenLabs**, **Groq** (`openai/gpt-oss-20b`), then **Nebius Token Factory**. If none returns a usable result, the website labels the result as rule-based.

- Provider keys stay on the server.
- Every model output is parsed and validated (command type, 1–90 min, URL allowlist, max 6 outline items).
- Live results show the **model name reported by the API**, **measured latency**, and **token counts only from the API `usage` field**. If the API omits usage, the UI says so; tokens are never estimated.
- Public no-login demo: the "One sentence in, a focus plan out" section, backed by `POST /api/demo/plan` (rate limited, plans only, queues nothing).

### Bodi agent: text it anything
`POST /api/agent` (extension bearer) runs one turn of a tool-calling loop. The extension sends the goal and the results of any previous actions, and the server returns the next validated Chrome actions or a final reply. ElevenLabs can handle requests from the extension popup and the website's **Do it** button with extension 0.5.1 or later. If its first turn fails, the existing Nebius and rule-based paths can pick up the request. If a provider fails after an action has been attempted, Bodi stops and reports the results it already has. Tool definitions and validation live in `lib/agent-tools.ts`. Chrome prompts the user before closing tabs, and Bodi limits requests to 12 actions.
Entry points: the extension popup's "Ask Bodi" box, the website's Web control "Do it" button and inbound texts (Linq webhook queues an `agent_task` command). The extension posts the summary to `POST /api/agent/reply`, which adds it to the feed and texts it back for SMS requests. E2E: `extension/scripts/e2e-agent.mjs` (fake Nebius server, real Chromium).

### Enable ElevenLabs

1. Create a private agent in [ElevenLabs](https://elevenlabs.io/app/agents). Enable **Authentication** and **Text only**, and leave **First message** empty. Keep the `conversation_initiation_metadata` and `agent_response` client events enabled. Select an ElevenLabs-provided language model so a separate model provider key is optional.
2. Set the agent's system prompt to `{{bodi_instructions}}`. If the dashboard asks for a test value, enter `You are Bodi.` The Bodi server supplies the real instructions per request. Publish the agent. [Dynamic variables](https://elevenlabs.io/docs/eleven-agents/customization/personalization/dynamic-variables)
3. Set `ELEVENLABS_AGENT_ID` to the published agent ID and add a scoped `ELEVENLABS_API_KEY` as a server-only secret. For local use, put both in `.env.local`. For a hosted demo, add both to the Production environment and redeploy. Consider setting a credit quota on the key and zero-day conversation retention for the demo. [API keys](https://elevenlabs.io/docs/overview/administration/workspaces/api-keys) · [Agent privacy](https://elevenlabs.io/docs/eleven-agents/customization/privacy)
4. Check `GET /api/status` for `webPlanner` and `chromeAgent` set to `elevenlabs`. Run a plan in the web demo and check the provider badge. Then install the updated extension, pair it, and ask Bodi to open a Google Doc. Confirm the action and final reply on the paired browser. The configuration status shows the selected provider, and these two requests verify end-to-end operation.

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
