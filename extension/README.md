# Bodi Chrome extension (Developer 2)

Manifest V3 extension: pairing with a Bodi session, heartbeat, web/SMS command execution, browser-distraction events, the floating Bodi on every tab, and the bridge for **Bodi Vision** (which now runs on the Bodi website at `/vision`).

## Load it
`chrome://extensions` → Developer mode → **Load unpacked** → this `extension/` folder. (Or unzip `dist/bodi-extension.zip`; see `INSTALL.txt`.)

Bodi floats in the corner of every tab (`content/pet.js`, mascot only): hover for today's focus, sessions, streak and the live timer; click to chat with the agent. Hide it from its chat; turn it back on in Settings on the Bodi website. On the Bodi website itself the site's own Bodi shows instead. Bodi shows a blue cursor where it clicks or scrolls on a visible page. On macOS, the separate [Bodi Pet](../desktop/) app floats above other apps.


## Bodi Vision
Bodi Vision lives on the website at `/vision` (code in `web/public/vision/`: `app.js`, `engine.js`, `attention.js`, `pen.js`, `ticker.js`). It loads MediaPipe Tasks Vision 1.4.0 (WASM from jsDelivr, models from Google's MediaPipe model bucket) and runs everything in that tab. The extension only receives what the page reports through the site bridge in `content/context.js`: `vision_status`, `vision_trigger` (check-in kind, confidence, duration) and `vision_calibrated`. The service worker turns a trigger into a desktop nudge and a `phone_detected` or `attention_drift` event, and pauses or resumes the Vision tab around breaks (`vision:control`). The old `vision/vision.html` only redirects to the website. The engine unit tests in `test/` import the files from `web/public/vision/`.

## AI: nothing to configure in the extension
AI runs on the Bodi backend. The extension uses it when you ask Bodi to do something, or when a page is unclear and AI site judging is enabled.

## Bodi agent
`lib/agent.js` drives the loop with `POST /api/agent`; `lib/tools.js` implements each Chrome action (same names as `web/lib/agent-tools.ts`) and returns `{ok, summary}`; `confirm/` is the window that asks before closing tabs (no answer in 60 s = no). Requests come from the Bodi pet chat on the website or as `agent_task` commands (website control box, texts). Permissions added for it: `tabGroups`, `bookmarks`.

## Rest of the extension
- `background.js`: pairing (`POST /api/pair`), heartbeat every 30 s with `visionEnabled`, command polling + ack (`setup_workspace`, `start_focus`, `start_break`, `stop_focus`), `browser_distraction` (domain only, 2 min per-domain cooldown, default list of social/video sites), retry queue for events.
- **Start from the popup:** pick a task and duration. Chrome starts a paired workspace timer or creates a guest session, and blocks off-task pages during focus.
- **Timer:** a paired extension owns timer transitions (the web API returns 409 to the site), so the service worker posts `break_started` (5 min) when a block ends and `break_ended` when the break ends, with an exact alarm plus the 30 s tick as backup.
- **Context-aware sites (no fixed blocklist):** `content/context.js` reads a page's title, search query, video channel, first heading and description, plus behaviour (scroll speed, click/key counts, time on page; never what you type). `lib/context.js` scores it against the session task (keyword overlap + subject expansions + educational cues) and usage (Shorts/Reels, feeds, ≥3 pages in 3 min, fast scrolling, entertainment cues). Verdicts: on task (leave alone), unsure (small in-page "Is this for your task?" card), off task (block page with the reasons, or a nudge card). "It's for my task" allows that page for the session; users also have Always allow / Always block lists. Work and study sites are always fine. Unclear pages can go to the backend AI via `lib/ai.js` `judgePageAI` → `POST /api/judge` (contract documented in that file; until the route exists, the local rules decide). Only the domain is sent as `browser_distraction`.
- `popup/` shows the shared countdown and lets you start, break, end, or pair with a code. Its Focus Studio and Settings links open the website (`/lockin`, `/account#blocking`); `studio/` and `options/` only redirect there.

## Scripts
```
npm test                         # unit tests (context rules, agent, Vision engine)
BODI_API=http://localhost:3000/api node scripts/e2e-pair.mjs   # pairing + events vs local web/
BODI_API=http://localhost:3000/api node scripts/e2e-flow.mjs --timer   # popup start, focus → break
BODI_API=http://localhost:3000/api FAKE_YT=127.0.0.1:8443 node scripts/e2e-context.mjs   # on/off-task YouTube judging
BODI_API=http://localhost:3000/api node scripts/e2e-agent.mjs   # agent loop vs local web/ with a fake Nebius (see file header)
npm run zip                      # dist/bodi-extension.zip
```

## Assumptions
- The spec message ended at "Reset detection"; implemented as: reset the timer when the signal clears, on resume, and after cooldown.
- Pause also turns the camera off (privacy first); Resume reopens it.
- Blocking uses `tabs.update` to the blocked page, so a page may show briefly before Bodi judges it.
- The content script is registered on all http(s) pages (needed to read titles and behaviour) but stays idle unless a focus session is active.
