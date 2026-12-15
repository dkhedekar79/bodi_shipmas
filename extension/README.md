# Bodi Chrome extension (Developer 2)

Manifest V3 extension: pairing with a Bodi session, heartbeat, web/SMS command execution, browser-distraction events, and **Bodi Vision**, real-time on-device phone and posture detection.

## Load it
`chrome://extensions` → Developer mode → **Load unpacked** → this `extension/` folder. (Or unzip `dist/bodi-extension.zip`; see `INSTALL.txt`.)

Bodi shows a blue cursor where it clicks or scrolls on a visible page. On macOS, the separate [Bodi Pet](../desktop/) app floats above other apps.


## Bodi Vision
Open Bodi Vision from Settings on the Bodi website (Blocking → Open Bodi Vision). It runs in a dedicated tab so it keeps running when you switch tabs.

- **Models (bundled, free, pretrained):** Face Landmarker (head angle + eye gaze), EfficientDet-Lite2 (COCO `cell phone`; Lite0 missed real phones), Pose Landmarker Lite, Hand Landmarker. `@mediapipe/tasks-vision` 1.4.0 bundle + WASM in `vendor/`. GPU delegate with CPU fallback. Nothing loads remotely; CSP is `script-src 'self' 'wasm-unsafe-eval'`, `connect-src` limited to the Bodi API.
- **Main signal = calibrated attention (`vision/attention.js`):** head pitch/yaw from face-mesh depth and eye direction from the `eyeLook*` blendshapes (no expressions/identity). A 15-second calibration (look at the camera, then follow a dot to the screen's centre, corners and bottom edge) learns your personal focus zone; before that a generous provisional zone is learned from the first seconds. Phone-use likelihood = head down beyond the zone (42%) + eyes below the screen (38%) + neck/face drop (15%) + phone seen (35%, +25% in hand). Nudge at ≥60% held for the sustain time. Eyes-only or head-only down stays under 60% (notes, keyboard).
- **Live feedback:** big status ("Focused", "Looking down · 3s", "Phone posture: head and eyes down", "Face not visible"), attention and phone-likelihood meters, per-signal numbers vs your zone, and the score breakdown.
- **Camera:** 1280×720 (16:9) requested, minimum zoom, shown uncropped (`object-fit: contain`, stage matches the camera's aspect); permission denial, no camera, camera busy and disconnect are handled; all tracks stop on Pause, Stop, error or tab close.
- **Background tabs:** frames are pulled from the track with `MediaStreamTrackProcessor` and clocked by a Worker timer (`vision/ticker.js`), so inference continues when the tab is hidden (verified headless: frames stay fresh with the tab in the background).
- **Phone fusion (`vision/engine.js`):** the detector runs on the full frame ~3×/s; a phone counts as held if hand or pose wrist points are on it. Phones that sit still for 3 s and aren't held are ignored. Without face tracking, the original phone+hand/pose rules apply.
- **State machine:** `inactive → monitoring → possible_distraction → distraction_detected → cooldown → monitoring`, plus `paused` and `error`. The persistence timer resets if the signal clears (short detector misses under `dropoutMs` are tolerated). On trigger: on-page check-in, optional desktop notification, and `POST /api/events` `phone_detected {confidence, duration}` if paired. No repeats during cooldown; pausing/resuming doesn't skip a running cooldown.
- **Settings (on the Vision page):** detector confidence 0.50, sustain 5 s, 8 fps, cooldown 120 s (defaults), head and eye tracking, pose, hands, landmarks overlay, notification, send events.

## AI: nothing to configure in the extension
AI runs on the Bodi backend. The extension uses it when you ask Bodi to do something, or when a page is unclear and AI site judging is enabled.

## Bodi agent
`lib/agent.js` drives the loop with `POST /api/agent`; `lib/tools.js` implements each Chrome action (same names as `web/lib/agent-tools.ts`) and returns `{ok, summary}`; `confirm/` is the window that asks before closing tabs (no answer in 60 s = no). Requests come from the Bodi pet chat on the website or as `agent_task` commands (website control box, texts). Permissions added for it: `tabGroups`, `bookmarks`.

## Rest of the extension
- `background.js`: pairing (`POST /api/pair`), heartbeat every 30 s with `visionEnabled`, command polling + ack (`setup_workspace`, `start_focus`, `start_break`, `stop_focus`), `browser_distraction` (domain only, 2 min per-domain cooldown, default list of social/video sites), retry queue for events.
- **Start from the popup:** pick a task and duration. Chrome starts a paired workspace timer or creates a guest session, and blocks off-task pages during focus.
- **Timer:** a paired extension owns timer transitions (the web API returns 409 to the site), so the service worker posts `break_started` (5 min) when a block ends and `break_ended` when the break ends, with an exact alarm plus the 30 s tick as backup.
- **Context-aware sites (no fixed blocklist):** `content/context.js` reads a page's title, search query, video channel, first heading and description, plus behaviour (scroll speed, click/key counts, time on page; never what you type). `lib/context.js` scores it against the session task (keyword overlap + subject expansions + educational cues) and usage (Shorts/Reels, feeds, ≥3 pages in 3 min, fast scrolling, entertainment cues). Verdicts: on task (leave alone), unsure (small in-page "Is this for your task?" card), off task (block page with the reasons, or a nudge card). "It's for my task" allows that page for the session; users also have Always allow / Always block lists. Work and study sites are always fine. Unclear pages can go to the backend AI via `lib/ai.js` `judgePageAI` → `POST /api/judge` (contract documented in that file; until the route exists, the local rules decide). Only the domain is sent as `browser_distraction`.
- `popup/` shows the shared countdown and lets you start, break, end, or pair with a code. `studio/` shows session details, page judgments, chat, phone connection and Vision controls. `options/` has the site rules, AI toggle, Vision, and browser connection settings.

## Scripts
```
npm install && npm run vendor   # refresh vendor/ from node_modules
npm run models                   # (re)download models into models/
npm test                         # engine unit tests
npm run e2e -- video.y4m         # headless Chromium + fake camera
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
