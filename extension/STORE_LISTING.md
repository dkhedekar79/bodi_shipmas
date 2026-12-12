# Chrome Web Store submission kit

Upload `dist/bodi-extension.zip` (run `npm run zip`; the same build is served at https://bodi-shipmas.vercel.app/downloads/bodi-extension.zip) at https://chrome.google.com/webstore/devconsole (one-time $5 developer fee).

**Name:** Bodi
**Summary (≤132 chars):** Bodi keeps you locked in: synced focus timer, gentle nudges, and optional on-device phone detection with your webcam.
**Category:** Productivity · **Language:** English

**Description:**
Bodi is your AI accountability companion. Start a focus session at bodi-shipmas.vercel.app, pair the extension, and Bodi keeps you honest:
• Syncs your focus timer and breaks with the Bodi web app and your phone.
• Start a focus block right from the toolbar; Bodi sets up your workspace and runs the focus → break timer.
• Knows the difference between a revision video and a random one: judges each page against your task and how you're using it (Shorts, feeds, video hopping), blocks or nudges only when it's off task, and always explains why.
• Bodi Vision (optional): learns your focused posture in a 15-second calibration, then notices the phone posture (head craned down, eyes below the screen, phone in hand) and sends a gentle check-in. It runs 100% on your computer with open MediaPipe models. No video ever leaves your device.
You can pause or stop Vision at any time. Looking down at notes is never counted as a distraction.

**Single purpose:** Help the user stay focused during self-started focus sessions.

**Permission justifications:**
- `storage`: save the pairing token, settings and recent nudges locally.
- `alarms`: end focus blocks and breaks on time, send a heartbeat and check for commands from the user's Bodi session every 30 s.
- `tabs`: send an off-task tab to the Bodi block page and open the Bodi Vision page / workspace tabs.
- Content script on http(s) pages: during a focus block only, read the page title, search query, video channel and scroll/click counts to judge whether the page fits the user's task. Idle otherwise.
- `notifications`: show gentle nudges and confirmations.
- Host `https://bodi-shipmas.vercel.app/*`: talk to the user's own Bodi session API.
- Camera (requested at runtime on the Bodi Vision page only): on-device phone detection, only after the user clicks Start.

**Remote code:** No. All JavaScript, WASM and models are bundled.

**Data usage disclosures:** Collects "Web history" (page title, search and channel for unclear pages, only if the AI option is on) and "User activity" (domain of off-task sites during a session, phone-detected events) only to provide the feature; not sold; not used for unrelated purposes. Privacy policy URL: https://bodi-shipmas.vercel.app/privacy

**Assets needed:** 128×128 icon (`icons/icon128.png`), at least one 1280×800 screenshot (Bodi Vision page), optional 440×280 promo tile.
