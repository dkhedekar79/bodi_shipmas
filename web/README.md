# Bodi web + API (Developer 1)

Next.js 16 app: scroll-controlled product film, guest timer, dashboard, simulated demo, and the shared API contract v1.0.

## Deploy (Netlify)
- Repo-root `netlify.toml` sets base `web`, `npm run build`, publish `.next`; Netlify's Next.js adapter is automatic. Its `ignore` rule skips builds when `web/` is unchanged, so a config-only push needs "Trigger deploy → Deploy site" in Netlify.
- (Vercel also works: Root Directory `web`, see `web/vercel.json`.)
- Env vars (server only, never `NEXT_PUBLIC_`):
  - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` — run `supabase/schema.sql` first. Without them the API falls back to in-memory storage (degraded: not shared between serverless instances).
  - `GROQ_API_KEY` — enables Groq for focus plans, Linq drafts and Bodi agent turns.
  - `NEBIUS_API_KEY`, `NEBIUS_MODEL_ID` — optional Nebius configuration.
  - `LINQ_API_KEY`, `LINQ_WEBHOOK_SECRET`, `LIVE_MESSAGING=true`, `PREVERIFIED_PHONES=+44...` — optional; otherwise texts are simulated and labelled.
  - `ALLOWED_EXTENSION_ORIGINS=chrome-extension://<id>` — optional; defaults to any chrome-extension origin (bearer tokens are the real auth).
- Extension ZIP goes in `public/downloads/bodi-extension.zip`.

### Enable live planning and texting

1. Run [the Supabase schema](supabase/schema.sql) in the SQL editor and set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` on the production host. Rerun the schema for an existing database to add drafts, QR links, and server-role Data API grants. Deploying the web app does not apply the SQL. The webhook, phone verification and Chrome command polling all use that database.
2. Set `GROQ_API_KEY` in the production environment. Redeploy and run a plan in the public planner demo. Confirm the badge says Groq and shows model usage. [Groq API keys](https://console.groq.com/keys)
3. Choose the Bodi line in Linq and subscribe to `message.received` at `https://<production-host>/api/webhooks/linq?version=2026-02-03`. Set `LINQ_API_KEY`, the returned `LINQ_WEBHOOK_SECRET`, the assigned E.164 `LINQ_PHONE_NUMBER`, and `LIVE_MESSAGING=true`. The number enables the Apple Messages option on the QR setup page. [Linq webhook setup](https://docs.linqapp.com/channel/imessage/guides/webhooks/)
4. Redeploy and check `/api/status` on the production host for `database: "supabase"`, `aiPlanner: "groq"` and `messagingChannels.messages: true`. Status reports configuration. Verify delivery with a real test phone.
5. Start a Bodi session and scan the **Message Bodi** QR code. Open a messaging app from the phone setup page and send the `CONNECT` message. The code expires after ten minutes and can only link one sender. The dashboard shows the connection after the signed message arrives.
6. Pair Chrome and text Bodi “Help me revise cell biology for 30 minutes.” It should reply in the same chat with a draft. Text “Make it 20 minutes,” then `READY` to approve it. Check that the paired Chrome extension receives and opens one workspace. Drafts and queued focus plans expire when the guest session expires.
7. Text a direct request such as “Open a new document.” Confirm the paired extension receives the request and sends its summary back to the same phone connection.

Linq must be able to reach the production webhook over HTTPS without hosting-level login or site password protection. Bodi verifies Linq’s signature in the route.

### Enable the WhatsApp option

Request Linq WhatsApp access and complete Meta Embedded Signup for the Bodi line. Set the issued `LINQ_WHATSAPP_API_KEY` and the assigned E.164 `LINQ_WHATSAPP_NUMBER`. Create a WhatsApp webhook endpoint at `https://<production-host>/api/webhooks/whatsapp`, filtered to `message.received` and the Bodi line. Store its signing secret as `LINQ_WHATSAPP_WEBHOOK_SECRET`. Redeploy with `LIVE_MESSAGING=true` and confirm `messagingChannels.whatsapp` is true in `/api/status`. [Linq WhatsApp signup](https://docs.linqapp.com/channel/whatsapp/getting-started/connect-whatsapp/) · [Webhook registration](https://docs.linqapp.com/channel/whatsapp/api/resources/webhook_endpoints/methods/create/)

If using `PREVERIFIED_PHONES` for the demo, list the allowed E.164 sender numbers. The QR connection still requires a valid code. A sender identified only by an Apple email address or WhatsApp username needs the phone-number allowlist to be empty.

## API
See the handoff contract. Extra routes added (no contract changes): `GET /api/status`, `POST /api/plan` (web bearer, `{text}` → proposed command), `POST /api/disconnect` (revoke extension).

Tokens: `bw_…` web, `be_…` extension; 256-bit, stored as SHA-256 hashes. Pairing codes: 128-bit, 26 chars (dashes optional), 5 min, single use.

## Focus planner

The website turns a sentence into a validated focus plan (`setup_workspace`, `start_focus`, `start_break`, `stop_focus`). It uses **Groq** (`openai/gpt-oss-20b`) first when `GROQ_API_KEY` is set, then tries **Nebius Token Factory** if configured. If neither provider returns a usable result, the website labels the result as rule-based.

- Provider keys stay on the server.
- Every model output is parsed and validated (command type, 1–90 min, URL allowlist, max 6 outline items).
- Live results show the **model name reported by the API**, **measured latency**, and **token counts only from the API `usage` field**. If the API omits usage, the UI says so; tokens are never estimated.
- Public no-login demo: the Workspace planner on `/focus#open-model`, backed by `POST /api/demo/plan` (rate limited, plans only, queues nothing).

### Bodi agent: text it anything
`POST /api/agent` (extension bearer) runs one tool-calling turn using Groq when configured. The extension sends `{goal, steps}` and the server returns the next approved Chrome actions or a final reply. Tools and validation live in `lib/agent-tools.ts`. Chrome asks for confirmation before closing tabs. When a model is unavailable, the agent labels its rule-based response *Simulated*.
Entry points: the extension popup's "Ask Bodi" box, the website's Web control "Do it" button and inbound texts (Linq webhook queues an `agent_task` command). The extension posts the summary to `POST /api/agent/reply`, which adds it to the feed and texts it back for SMS requests. E2E: `extension/scripts/e2e-agent.mjs` (fake Nebius server, real Chromium).

### Run it
```bash
cd web
npm install
npm run demo          # http://localhost:3000/focus#open-model
npm test              # offline tests with mocked providers
```
Add `GROQ_API_KEY` to `.env.local` for local development or to the deployment environment on Netlify or Vercel. Set `NEBIUS_API_KEY` and `NEBIUS_MODEL_ID` if using Nebius as well. Restart or redeploy after changing environment variables. `GET /api/status` reports the configured website preference as `webPlanner`.

### Verify real token usage
1. Run one plan in the demo and note the model, latency and token count on the badge.
2. Check the usage page in the console for the provider named on the badge.
3. Or call `curl -s -XPOST localhost:3000/api/demo/plan -H 'content-type: application/json' -d '{"text":"Start my history essay for 25 minutes"}'` and read `telemetry` (`model`, `latencyMs`, `promptTokens`, `completionTokens`, `totalTokens`).
