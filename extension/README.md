# Bodi Chrome extension (Developer 2)

Manifest V3 extension: pairing with a Bodi session, heartbeat, web/SMS command execution, browser-distraction events, and **Bodi Vision**, real-time on-device phone and posture detection.

## Load it
`chrome://extensions` → Developer mode → **Load unpacked** → this `extension/` folder. (Or unzip `dist/bodi-extension.zip`; see `INSTALL.txt`.)

## Bodi Vision
Dedicated page (`vision/vision.html`, opened from the popup), never the popup, so it keeps running when you switch tabs.

- **Models (bundled, free, pretrained):** EfficientDet-Lite0 (COCO, `cell phone`), Pose Landmarker Lite, Hand Landmarker. `@mediapipe/tasks-vision` 1.4.0 bundle + WASM in `vendor/`. GPU delegate with CPU fallback. Nothing loads remotely; CSP is `script-src 'self' 'wasm-unsafe-eval'`, `connect-src` limited to the Bodi API.
- **Camera:** 640×480 requested; permission denial, no camera, camera busy and disconnect are handled; all tracks stop on Pause, Stop, error or tab close.
- **Background tabs:** frames are pulled from the track with `MediaStreamTrackProcessor` and clocked by a Worker timer (`vision/ticker.js`), so inference continues when the tab is hidden (verified headless: frames stay fresh with the tab in the background).
- **Fusion (`vision/engine.js`):** a phone must pass the confidence threshold, then counts as *possible engagement* only if a hand (hand landmarks, or pose wrists/fingers) is on or near it, or the head is down relative to the user's calibrated upright posture *and* the phone is moving. Phones that sit still for 3 s and aren't held are ignored. Looking down without a phone is never a distraction. No face/identity/emotion recognition.
- **State machine:** `inactive → monitoring → possible_distraction → distraction_detected → cooldown → monitoring`, plus `paused` and `error`. The persistence timer resets if the signal clears (short detector misses under `dropoutMs` are tolerated). On trigger: on-page check-in, optional desktop notification, and `POST /api/events` `phone_detected {confidence, duration}` if paired. No repeats during cooldown; pausing/resuming doesn't skip a running cooldown.
- **Settings (on the Vision page):** confidence 0.70, sustain 5 s, 5 fps, cooldown 120 s (defaults), pose, hands, landmarks overlay, notification, send events.

## AI: nothing to configure in the extension
All AI runs on the Bodi backend, which holds the key (`AI_API_KEY` / Nebius env vars on Vercel, see `web/README.md`). The extension has one AI entry point, `lib/ai.js` → `POST /api/plan`, used when you start a session from the popup with “Set up my workspace”. Without a key the backend answers with its labelled rule-based planner, so everything works today and gets smarter as soon as the key is set. **No key ships in the extension.** New AI features: add a backend route, then one function in `lib/ai.js`.

## Rest of the extension
- `background.js`: pairing (`POST /api/pair`), heartbeat every 30 s with `visionEnabled`, command polling + ack (`setup_workspace`, `start_focus`, `start_break`, `stop_focus`), `browser_distraction` (domain only, 2 min per-domain cooldown, default list of social/video sites), retry queue for events.
- **Start from the popup:** task + 15/25/45/60 min → `POST /api/session`, pairs itself, then asks the planner to set up the workspace (opens allowlisted docs, shows an outline). Pairing with a code from the website still works.
- **Timer:** a paired extension owns timer transitions (the web API returns 409 to the site), so the service worker posts `break_started` (5 min) when a block ends and `break_ended` when the break ends, with an exact alarm plus the 30 s tick as backup.
- **Distracting sites:** block (default) or nudge, set in Options. Blocked tabs go to `blocked/blocked.html` with “Back to work” and “I need it for 5 minutes”. Only the domain is ever sent.
- `popup/`: start a block, pair with a code, session status and outline, break/stop, open/pause/resume Vision. `options/`: site list and mode, Vision, connection, unpair.

## Scripts
```
npm install && npm run vendor   # refresh vendor/ from node_modules
npm run models                   # (re)download models into models/
npm test                         # engine unit tests
npm run e2e -- video.y4m         # headless Chromium + fake camera
BODI_API=http://localhost:3000/api node scripts/e2e-pair.mjs   # pairing + events vs local web/
BODI_API=http://localhost:3000/api node scripts/e2e-flow.mjs --timer   # popup start, blocking, focus → break
npm run zip                      # dist/bodi-extension.zip
```

## Assumptions
- The spec message ended at "Reset detection"; implemented as: reset the timer when the signal clears, on resume, and after cooldown.
- Pause also turns the camera off (privacy first); Resume reopens it.
- Blocking uses `tabs.update` to the blocked page (no `<all_urls>` or declarativeNetRequest permission needed), so a blocked site may flash for a moment before the redirect.
