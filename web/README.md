# Bodi web + API (Developer 1)

Next.js 16 app: scroll-controlled product film, onboarding, a dashboard of every study session, the lock-in tab, and the shared API contract v1.0.

## The app

There is no sign-up or log-in. A visitor's real-user count comes from texting Bodi (the Merry Shipmas ingest in `lib/shipmas.ts`); the website just needs to remember the browser.

- **Starting** (`/onboarding`, first step): an optional name and agreeing to the [Terms](app/terms/page.tsx) (version `2026-12-13`, stored per workspace) and the Privacy Policy. `POST /api/start` creates a private workspace and sets an HTTP-only `bodi_auth` cookie (about 13 months, renewed monthly while used) plus a readable `bodi_signed_in` hint cookie. Only the token's hash is stored.
- **Onboarding**: connect Chrome (one click when the extension is installed, or a pairing code), calibrate Vision, and connect a phone by QR. Steps can be skipped and rerun from the menu. A fresh extension install opens this page.
- **Vision photo questions** (`/vision`): turn on the camera, hold up your work, and choose **Take photo & ask** with a question. Each submission sends one photo and the question to the configured ElevenLabs agent. Enable [File Input](https://elevenlabs.io/docs/eleven-agents/customization/multimodal-input) and choose a model that supports images. Focus detection runs locally.
- **Hands-free Vision**: in a browser with Web Speech support, select **Start hands-free** after the camera starts. The browser transcribes the question, Bodi captures one photo and the browser reads the answer aloud. Say “stop listening” or close the Vision tab to end the mode. Use **Draw diagram** to generate a labeled illustration from text alone.
- **Dashboard** (`/dashboard`): start a lock-in (optionally letting Bodi set up tabs), weekly focus chart, streak and focus score, setup status, and the full session history grouped by day. Blocks are built from events by `lib/history.ts`.
- **Lock in** (`/lockin`): the timer, breaks, end session, and a chat with Bodi that sends `agent_task` commands through the paired extension and shows its replies.
- **Settings** (`/account`): change the name, disconnect Chrome or the phone, and delete all data (`DELETE /api/me` with `{confirm:"delete"}`).
- Each workspace has one long-lived session that the extension and phone pair to. Cookie-authenticated API calls act as the web role on it, and cookie-authenticated writes must come from the same origin. `proxy.ts` sends browsers without the cookie from app pages to `/onboarding`. The old `/focus` and `/setup` pages redirect to `/dashboard` and `/onboarding`.

## Deploy (Netlify)
- Repo-root `netlify.toml` sets base `web`, `npm run build`, publish `.next`; Netlify's Next.js adapter is automatic. Its `ignore` rule skips builds when `web/` is unchanged, so a config-only push needs "Trigger deploy → Deploy site" in Netlify.
- (Vercel also works: Root Directory `web`, see `web/vercel.json`.)
- Env vars (server only, never `NEXT_PUBLIC_`):
  - `DATABASE_URL` — plain PostgreSQL 13+ (for example a self-hosted server). When set, it is used instead of Supabase. Run [postgres/schema.sql](postgres/schema.sql) as the app's database user first (`psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f postgres/schema.sql`; safe to rerun). Remote servers always use TLS with full certificate checks, and any `sslmode` in the URL is ignored. For a self-signed server certificate, set `DATABASE_CA_CERT` to the CA certificate's PEM text. The pool holds one connection per serverless instance; `DATABASE_POOL_MAX` (up to 10) raises it. Only `localhost` may connect without TLS.
  - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` — used when `DATABASE_URL` is not set. Run `supabase/schema.sql` in the project's SQL Editor first (rerun it on an existing database to add the workspace tables `users` and `user_logins` and `sessions.user_id`). Use the project URL and a server-side Supabase secret API key (`sb_secret_…`, or an existing `service_role` key). Without shared storage, serverless instances can lose sessions between pairing and agent requests.
  - `GROQ_API_KEY` — enables Groq for website planning and interactive Chrome requests.
  - `ELEVENLABS_API_KEY`, `ELEVENLABS_AGENT_ID` — enables ElevenLabs for website planning and interactive Chrome requests.
  - `BODI_AI_PROVIDER` — optional preference. Use `elevenlabs` or `groq`. If both providers are configured, Bodi defaults to ElevenLabs and switches to Groq when needed.
  - `NEBIUS_API_KEY`, `NEBIUS_MODEL_ID` — enables Nebius Token Factory for the Bodi agent and as backup for the website planner.
  - `LINQ_API_KEY`, `LINQ_WEBHOOK_SECRET`, `LIVE_MESSAGING=true`, `PREVERIFIED_PHONES=+44...` — optional; otherwise texts are simulated and labelled.
  - `ALLOWED_EXTENSION_ORIGINS=chrome-extension://<id>` — optional; defaults to any chrome-extension origin (bearer tokens are the real auth).
- Extension ZIP goes in `public/downloads/bodi-extension.zip`.

### Enable live planning and texting

1. Run [the Supabase schema](supabase/schema.sql) in the SQL editor and set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` on the production host, or use plain Postgres with [postgres/schema.sql](postgres/schema.sql) and `DATABASE_URL` as described above. Rerun the schema for an existing database to add drafts, QR links, and server-role Data API grants. Deploying the web app does not apply the SQL. The webhook, phone verification and Chrome command polling all use that database.
2. Set `GROQ_API_KEY` in the production environment. Redeploy and check `/api/status` reports the planner, or call `/api/demo/plan` as below. [Groq API keys](https://console.groq.com/keys)
3. Choose the Bodi line in Linq and subscribe to `message.received` at `https://<production-host>/api/webhooks/linq?version=2026-02-03`. Set `LINQ_API_KEY`, the returned `LINQ_WEBHOOK_SECRET`, the assigned E.164 `LINQ_PHONE_NUMBER`, and `LIVE_MESSAGING=true`. The number enables the Apple Messages option on the QR setup page. [Linq webhook setup](https://docs.linqapp.com/channel/imessage/guides/webhooks/)
4. Redeploy and check `/api/status` on the production host for `database: "postgres"` (or `"supabase"`), `aiPlanner: "groq"` and `messagingChannels.messages: true`. Status reports configuration. Verify delivery with a real test phone.
5. Open **Setup → Connect your phone** and scan the QR code. Open a messaging app from the phone setup page and send the `CONNECT` message. The code expires after ten minutes and can only link one sender. The dashboard shows the connection after the signed message arrives.
6. Pair extension v0.9.0 and leave Chrome running. Text “Open a Google Doc”, wait for the result, then send “Pin it”. Verify one tab opened, the same tab was pinned and each request received one result. Ask “What tabs are open?” to verify the assistant can read live browser state. Closing tabs still prompts on the laptop.
7. Check the timestamp and outcome of `lastAi.triage` in `/api/status`. A signed URL 401 means ElevenLabs rejected the request. Verify the server's Agents access or configure Groq as described below. The agent can use Nebius when the interactive providers fail. Basic commands and session stats work during an outage. Open-ended questions require a working model.

The webhook can answer a question, schedule a timer control or save the first validated Chrome actions with a five-minute command. A connected client checks for commands about every 2.5 seconds between 30-second alarms. This trades more API reads for quicker pickup. When Chrome appears offline, Bodi sends a heads-up. A connected user gets the result after execution. Only a pre-existing draft needs `READY`. Text `STOP` to revoke the phone link.

Linq must be able to reach the production webhook over HTTPS without hosting-level login or site password protection. Bodi verifies Linq’s signature in the route.

### Enable the WhatsApp option

Request Linq WhatsApp access and complete Meta Embedded Signup for the Bodi line. Set the issued `LINQ_WHATSAPP_API_KEY` and the assigned E.164 `LINQ_WHATSAPP_NUMBER`. Create a WhatsApp webhook endpoint at `https://<production-host>/api/webhooks/whatsapp`, filtered to `message.received` and the Bodi line. Store its signing secret as `LINQ_WHATSAPP_WEBHOOK_SECRET`. Redeploy with `LIVE_MESSAGING=true` and confirm `messagingChannels.whatsapp` is true in `/api/status`. [Linq WhatsApp signup](https://docs.linqapp.com/channel/whatsapp/getting-started/connect-whatsapp/) · [Webhook registration](https://docs.linqapp.com/channel/whatsapp/api/resources/webhook_endpoints/methods/create/)

For single-phone testing, the [Linq WhatsApp Sandbox](https://docs.linqapp.com/channel/whatsapp/getting-started/sandbox/) provides a sandbox key and a shared sender number. Use its webhook signing secret and sender number for the same settings. Each incoming WhatsApp message opens a new 24-hour window for free-form replies. The sandbox also caps total sends.

In Chrome, open **Connect phone** and choose **iMessage** or **WhatsApp**. The QR keeps that choice when scanned. To switch an existing connection, open **Manage**, disconnect the phone, and choose the other channel.

If using `PREVERIFIED_PHONES` for the demo, list the allowed E.164 sender numbers. The QR connection still requires a valid code. A sender identified only by an Apple email address or WhatsApp username needs the phone-number allowlist to be empty.

## API
See the handoff contract. Extra routes added (no contract changes): `GET /api/status`, `POST /api/plan` (web bearer, `{text}` → proposed command), `POST /api/disconnect` (revoke extension).

Tokens: `bw_…` web, `be_…` extension; 256-bit, stored as SHA-256 hashes. Pairing codes: 128-bit, 26 chars (dashes optional), 5 min, single use.

## Focus planner

The website turns a sentence into a validated focus plan (`setup_workspace`, `start_focus`, `start_break`, `stop_focus`). It tries the preferred provider first, then the other of **ElevenLabs** and **Groq** (`openai/gpt-oss-20b`) when configured. It can also fall back to **Nebius Token Factory** or the labelled rule-based planner.

- Provider keys stay on the server.
- Every model output is parsed and validated (command type, 1–90 min, URL allowlist, max 6 outline items).
- Live results show the **model name reported by the API**, **measured latency**, and **token counts only from the API `usage` field**. If the API omits usage, the UI says so; tokens are never estimated.
- `POST /api/demo/plan` stays available for tests and curl checks (rate limited, plans only, queues nothing).

### Bodi agent: text it anything
`POST /api/agent` (extension bearer) runs one turn of a tool-calling loop. The extension sends the goal and the results of any previous actions, and the server returns the next validated Chrome actions or a final reply. Requests from **Do it**, **Ask Bodi** and texts use the preferred configured provider (ElevenLabs by default) and switch between ElevenLabs and Groq if a turn fails. The replacement provider receives the tool results already collected. Bodi filters out repeated attempts to change the browser with the same arguments. If both providers fail after actions have been attempted, Bodi reports the results it already has. Before actions start it can also fall back to Nebius or rules. Chrome prompts the user before closing tabs, and Bodi limits requests to 30 actions.

Inside pages the agent can inspect elements (refs like `e12`), click (including double-click and real mouse clicks), type (with Enter to submit), press keys and shortcuts, scroll the page or an app's inner pane (loading more on infinite feeds), read or search the page text, pick dropdown options and go back or forward. Typing into rich editors and key presses use Chrome's debugger for a few seconds per action. Page tools default to the active tab. Run `node extension/scripts/e2e-browse.mjs` to check them against local fixture pages in Chromium. It needs no server.
Entry points: the extension popup's "Ask Bodi" box, the lock-in chat on the website and inbound texts (Linq webhook queues an `agent_task` command). The extension posts the summary to `POST /api/agent/reply`, which adds it to the feed and texts it back for SMS requests. E2E: `extension/scripts/e2e-agent.mjs` (fake Nebius server, real Chromium).

### Enable ElevenLabs

1. Save an Agents-enabled `ELEVENLABS_API_KEY` in `web/.env.local`, then run `node --env-file=.env.local scripts/setup-elevenlabs.mjs` from `web/`. The command creates or verifies a private, text-only Bodi agent and prints its `ELEVENLABS_AGENT_ID`. The key stays in the local environment file.
2. In production, set `ELEVENLABS_AGENT_ID` and `ELEVENLABS_API_KEY` as server-side variables and redeploy. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` as well. Apply the current `supabase/schema.sql` even if you ran an earlier version, so the website can enqueue Chrome agent requests.
3. Install the updated extension from [the live Bodi site](https://bodi-shipmas.vercel.app/downloads/bodi-extension.zip), pair it to a fresh session, and use **Ask Bodi** to open a Google Doc. The popup identifies the provider that answered. Ask Bodi something from the lock-in tab to verify the other entry point. `GET /api/status` reports the preferred provider in `webPlanner` and `chromeAgent` and reports `database: "supabase"` when shared storage is configured.
4. To enable automatic failover, add `GROQ_API_KEY`. Set `BODI_AI_PROVIDER=groq` if you want Groq to go first.

For manual setup, [create an ElevenLabs agent](https://elevenlabs.io/app/agents) with **Authentication** and **Text only** enabled and an empty **First message**. Enable the `agent_response` client event and set the system prompt to `{{bodi_instructions}}` with a test value such as `You are Bodi.` Turn on **File Input** (Settings > Advanced) and choose an ElevenLabs-supplied model that reads images, such as GPT-4.1 mini, so the agent can see the screenshots Bodi takes. Publish the agent. Without File Input, screenshots fall back to a text note and the agent reads the page instead. [Dynamic variables](https://elevenlabs.io/docs/eleven-agents/customization/personalization/dynamic-variables)

### Run it
```bash
cd web
npm install
npm run dev           # http://localhost:3000 (in-memory store without SUPABASE_URL)
npm test              # offline tests with mocked providers
```
Add `GROQ_API_KEY` to `.env.local` for local development or to the deployment environment on Netlify or Vercel. Set `NEBIUS_API_KEY` and `NEBIUS_MODEL_ID` if using Nebius as well. Restart or redeploy after changing environment variables. `GET /api/status` reports the configured website preference as `webPlanner`.

### Verify real token usage
Call `curl -s -XPOST localhost:3000/api/demo/plan -H 'content-type: application/json' -d '{"text":"Start my history essay for 25 minutes"}'` and read `telemetry` (`model`, `latencyMs`, `promptTokens`, `completionTokens`, `totalTokens`).


### Local iMessage and Chromium test

Run the following from `web/` in a development checkout. These fixture settings send Linq and model traffic to a local mock. Use a second terminal to run `node extension/scripts/e2e-text.mjs` from the integrated repository root with Playwright and its Chromium installed. You can set `CHROMIUM_PATH` to a Chrome for Testing executable.

```sh
SUPABASE_URL='' MS_INGEST_KEY='' ELEVENLABS_API_KEY='' GROQ_API_KEY='' \
LINQ_API_KEY=test LINQ_PHONE_NUMBER='+15550101234' LIVE_MESSAGING=true \
LINQ_WEBHOOK_SECRET="whsec_$(node -e 'console.log(Buffer.alloc(32,1).toString("base64"))')" \
LINQ_WHATSAPP_API_KEY=fixture LINQ_WHATSAPP_NUMBER='+15550101235' LINQ_WHATSAPP_WEBHOOK_SECRET=fixture \
LINQ_BASE_URL=http://127.0.0.1:4048 NEBIUS_BASE_URL=http://127.0.0.1:4048/v1 \
NEBIUS_API_KEY=fixture NEBIUS_MODEL_ID=fake npm run dev -- -H 127.0.0.1 -p 3048
```

The test signs local webhook fixtures, pairs a temporary browser profile, opens and pins a local notes tab, then checks background inspection, a disclosure and an unattended button click in a second tab. It also searches a local video fixture, filters competing links, verifies the requested result in a background tab and checks outbound replies. Closing the video tab requires desktop approval. It never needs production credentials.

### Enable Google Drive

1. In one Google Cloud project, enable the Google Drive API and Google Picker API. Configure the OAuth consent screen for Bodi and add test accounts while the app is in Testing.
2. Create a Web application OAuth client. Add the Bodi origin to authorized JavaScript origins and register its exact `/api/integrations/google-drive/callback` URL as an authorized redirect URI. For local dev the URL is `http://localhost:3000/api/integrations/google-drive/callback`.
3. Create a browser API key restricted to the site's referrers and the Google Picker API. Set the six `GOOGLE_DRIVE_*` variables in `.env.example`. Use the numeric Cloud project number for Picker and keep the encryption key stable across deployments.
4. For Supabase, run [the Google Drive migration](supabase/migrations/20261217_google_drive_connections.sql) before enabling the env vars. For plain PostgreSQL, apply the `google_drive_connections` block from `postgres/schema.sql`. Publish the OAuth app for external use when ready. Testing grants can expire after seven days.
5. In Bodi Settings → Google Drive, choose **Connect Google Drive**, then **Choose files**. Select individual Docs, Slides or PDFs. Google grants per-file access with `drive.file`. Bodi makes read-only requests to Drive.

With a linked phone, text **Find in Drive: Biology Notes** to see matching names, **Open from Drive: Biology Notes and focus for 25 minutes** to open one match and start a timer, or **Read from Drive: Biology Notes** for a short plain-text excerpt from a Doc or Slides file. Opening files requires the paired Bodi extension 0.14.1 or later. PDF files can be found and opened. The connector can be removed in Settings.

### Enable Classroom, Meet, Slack or Discord

These connections use standard API access and do not opt into a paid tier. Configure only the providers you want. Keep Google Workspace API projects on the no-cost Standard tier.

1. Apply [the service connections migration](supabase/migrations/20261217_service_connections.sql) to Supabase, or apply the `service_connections` block from `postgres/schema.sql` to plain PostgreSQL.
2. Set `BODI_CONNECTOR_ORIGIN` to the public website origin (no trailing slash) and generate a stable `BODI_CONNECTOR_TOKEN_KEY` with `openssl rand -hex 32`. Configure the matching client ID and secret listed in `.env.example`.
3. Register `BODI_CONNECTOR_ORIGIN/api/integrations/services/callback/<provider>` as an exact OAuth redirect URI. Each row below gives the provider suffix and scope.
4. Deploy and connect a test account in **Settings → Work and study connections**. Search from Settings, then test opening a result via a linked phone with extension 0.14.2 or later.

| Provider | Setup and permissions | Example text |
| --- | --- | --- |
| `classroom` | Enable Google Classroom API. Request `classroom.courses.readonly` and `classroom.coursework.me.readonly` with the Google scope prefix. Use an account enrolled as a student. Check Google OAuth verification and school admin approval before rollout. | `Open from Classroom: next` |
| `meet` | Enable Google Calendar API. Request `calendar.events.readonly` with the Google scope prefix. Bodi looks for Meet links in the primary calendar over the next seven days. Set up Google OAuth verification for public use. | `Open from Meet: next` |
| `slack` | Create a Slack app with user scopes `channels:read` and `channels:history`. Enable OAuth distribution for workspaces other than the app's own. Some workspaces require an approval. Requests search up to 15 recent messages in one named public channel the user has joined. | `Open from Slack: #design checklist` |
| `discord` | Create a Discord application and enable the OAuth redirect with scope `guilds`. No Discord bot installation or message permissions are needed. | `Open from Discord: Shipmas` |

Use a dedicated Google Cloud project for each Google integration if provider-side disconnect should revoke only that integration. Google may revoke other grants that share a Cloud project. Drive and Slides continue to use one per-file connection in Google Picker. Gmail mailbox access is excluded because server-side access to its restricted mail scopes requires a security assessment for public distribution.
