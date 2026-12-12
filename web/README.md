# Bodi web + API (Developer 1)

Next.js 16 app: public landing, guest timer, dashboard, simulated demo, and the shared API contract v1.0.

## Deploy (Vercel)
- Root directory: `web`
- Env vars (server only, never `NEXT_PUBLIC_`):
  - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` — run `supabase/schema.sql` first. Without them the API falls back to in-memory storage (degraded: not shared between serverless instances).
  - `NEBIUS_API_KEY`, `NEBIUS_MODEL_ID` — the planner runs on Nebius Token Factory. The model defaults to `zai-org/GLM-5.4`. The web demo labels rule-based fallback results *Simulated*.
  - `LINQ_API_KEY`, `LINQ_WEBHOOK_SECRET`, `LIVE_MESSAGING=true`, `PREVERIFIED_PHONES=+44...` — optional; otherwise texts are simulated and labelled.
  - `ALLOWED_EXTENSION_ORIGINS=chrome-extension://<id>` — optional; defaults to any chrome-extension origin (bearer tokens are the real auth).
- Extension ZIP goes in `public/downloads/bodi-extension.zip`.

### Enable live planning and texting

1. Run [the Supabase schema](supabase/schema.sql) in the SQL editor and set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` on Vercel. Run the schema again if the tables were created before the SMS draft status was added. The webhook, phone verification and Chrome command polling need the same database.
2. Set `NEBIUS_API_KEY` to a Token Factory key on a project with available inference credit. Set `NEBIUS_MODEL_ID` only if you choose another model. The model list can succeed when inference credit is exhausted. Redeploy and run a plan at [the open-model demo](https://usebodi.vercel.app/#open-model). Confirm that the result shows Nebius with a model name and measured token usage. The demo response reports `fallbackReason: "credits_exhausted"` when Token Factory rejects inference for insufficient credits. [Nebius billing and promo codes](https://docs.tokenfactory.nebius.com/other-capabilities/billing)
3. Choose the Bodi line in Linq and create a subscription for `message.received` at `https://usebodi.vercel.app/api/webhooks/linq?version=2026-02-03`. Set `LINQ_API_KEY`, the returned `LINQ_WEBHOOK_SECRET`, the assigned E.164 `LINQ_PHONE_NUMBER`, and `LIVE_MESSAGING=true` in Vercel. The number enables the Apple Messages option on the QR setup page. [Linq webhook setup](https://docs.linqapp.com/channel/imessage/guides/webhooks/)
4. Redeploy and check [Bodi status](https://usebodi.vercel.app/api/status) for `database: "supabase"`, `aiPlanner: "nebius"`, `liveMessaging: true` and `inboundSms: true`. Status reports configuration. Verify delivery with a real test phone.
5. Start a Bodi session and scan the **Message Bodi** QR code. Open a messaging app from the phone setup page and send the `CONNECT` message. The code expires after ten minutes and can only link one sender. The dashboard shows the connection after the signed message arrives.
6. Pair Chrome and text Bodi “Help me revise cell biology for 30 minutes.” It should reply in the same chat with a draft. Text “Make it 20 minutes,” then `READY`. Check that Chrome gets one workspace request and opens it after desktop confirmation. Drafts and queued focus plans expire when the guest session expires.

### Enable the WhatsApp option

Request Linq WhatsApp access and complete Meta Embedded Signup for the Bodi line. Set the issued `LINQ_WHATSAPP_API_KEY` and the assigned E.164 `LINQ_WHATSAPP_NUMBER`. Create a WhatsApp webhook endpoint at `https://usebodi.vercel.app/api/webhooks/whatsapp`, filtered to `message.received` and the Bodi line. Store its signing secret as `LINQ_WHATSAPP_WEBHOOK_SECRET`. Redeploy with `LIVE_MESSAGING=true` and confirm `messagingChannels.whatsapp` is true in [Bodi status](https://usebodi.vercel.app/api/status). [Linq WhatsApp signup](https://docs.linqapp.com/channel/whatsapp/getting-started/connect-whatsapp/) · [Webhook registration](https://docs.linqapp.com/channel/whatsapp/api/resources/webhook_endpoints/methods/create/)

If using `PREVERIFIED_PHONES` for the demo, list the allowed E.164 sender numbers. The QR connection still requires a valid code. A sender identified only by an Apple email address or WhatsApp username needs the phone-number allowlist to be empty.

## API
See the handoff contract. Extra routes added (no contract changes): `GET /api/status`, `POST /api/plan` (web bearer, `{text}` → proposed command), `POST /api/disconnect` (revoke extension).

Tokens: `bw_…` web, `be_…` extension; 256-bit, stored as SHA-256 hashes. Pairing codes: 128-bit, 26 chars (dashes optional), 5 min, single use.

## Nebius Power-Up: open-model planner

The core "text Bodi to start" feature turns one sentence into a validated plan (`setup_workspace`, `start_focus`, `start_break`, `stop_focus`) using an open model on **Nebius Token Factory** (`https://api.tokenfactory.nebius.com/v1/chat/completions`).

- Server only: `lib/nebius.ts` reads `NEBIUS_API_KEY` and `NEBIUS_MODEL_ID`; nothing reaches the browser.
- Every model output is parsed and validated (command type, 1–90 min, URL allowlist, max 6 outline items). Malformed output is rejected and the request falls back to the rule-based planner, labelled *Simulated*.
- Live results show the **model name reported by the API**, **measured latency**, and **token counts only from the API `usage` field**. If the API omits usage, the UI says so; tokens are never estimated.
- Public no-login demo: the "One sentence in, a focus plan out" section, backed by `POST /api/demo/plan` (rate limited, plans only, queues nothing).

### Run it
```bash
cd web
npm install
npm run demo          # http://localhost:3000/#open-model  (simulated unless NEBIUS_* are set)
npm test              # offline tests, Nebius mocked
```
For live mode, put `NEBIUS_API_KEY` in `.env.local` or Vercel and restart. Add `NEBIUS_MODEL_ID` to override the default. `GET /api/status` then reports `"aiPlanner":"nebius"`.

### Verify real token usage
1. Run one plan in the demo and note the model, latency and token count on the badge.
2. Open the Nebius Token Factory console, go to usage/billing for the same API key, and confirm a request for that model at that time with matching prompt/completion tokens.
3. Or call `curl -s -XPOST localhost:3000/api/demo/plan -H 'content-type: application/json' -d '{"text":"Start my history essay for 25 minutes"}'` and read `telemetry` (`model`, `latencyMs`, `promptTokens`, `completionTokens`, `totalTokens`).
