# Chrome Web Store submission kit (v0.9.0)

Everything below is copy-paste ready for the Developer Dashboard at https://chrome.google.com/webstore/devconsole. A developer account costs a one-time US$5 fee and needs 2-step verification on the Google account.

## 1. Package

- Run `npm run zip` in `extension/`. Upload `dist/bodi-extension.zip` (about 29 MB, manifest at the root, v0.9.0). Its contents match the website download at `web/public/downloads/bodi-extension.zip`.
- Every later upload needs a higher `version` in `manifest.json`.

## 2. Store listing tab

**Name:** Bodi

**Summary (132 characters or fewer):**
Text Bodi your task and it sets up your browser, runs a focus timer and nudges you back when you drift. Focus detection runs on-device.

**Category:** Workflow & Planning · **Language:** English (United Kingdom)

**Description:**

```
Bodi is a focus buddy you can text. Tell it what you need to do and your browser is ready when you sit down: the right tabs open, a timer running and Bodi keeping you on task.

WHAT BODI DOES
• Sets up your workspace. Start a focus block from the toolbar, the Bodi website or a text from your phone. Bodi opens the right tabs, groups them and starts a focus → break timer.
• Does browser chores for you. Ask Bodi to open a Google Doc, find a revision video, pin a tab or list what's open. It researches what you ask for and opens the best sites, follows links, scrolls, clicks buttons, types into search boxes and documents, and can look at a tab with a screenshot, all in background tabs so you can keep working.
• Knows a revision video from a random one. During a focus block, Bodi judges each page against your task and how you're using it (Shorts, feeds, video hopping). It blocks or nudges only when the page is off task and always explains why. Say "It's for my task" to carry on.
• Bodi on every tab. A small Bodi floats in the corner: hover for today’s focus time, click to chat.
• Bodi Vision (optional, on the Bodi website). Calibrate in 15 seconds and Bodi notices when you’re looking down at a phone, then sends a gentle check-in. MediaPipe analyses video on your computer for focus detection. Looking down at notes doesn't count.

PRIVACY
• The camera is off until you turn it on. If you submit a question about your work on the Vision page, the website sends one camera photo and your question to ElevenLabs.
• Pages are read only during a focus block or while a request you made is running.
• Bodi never types into password, payment or security-code fields. Closing tabs asks you first.
• No ads, no analytics trackers and no selling of data.

Bodi was built for the Merry Shipmas 2026 hackathon. Privacy policy: https://bodi-shipmas.vercel.app/privacy
```

**Graphics** (in `extension/store-assets/`):

| Slot | File |
| --- | --- |
| Store icon 128×128 | `icons/icon128.png` (already in the package) |
| Screenshots 1280×800 | `1-focus-studio.jpg`, `2-toolbar-popup.jpg`, `3-off-task-block.jpg`, `4-bodi-vision.jpg` |
| Small promo tile 440×280 | `promo-440x280.jpg` |

**Official URL / homepage:** https://bodi-shipmas.vercel.app · **Support URL:** https://github.com/dkhedekar79/bodi_shipmas/issues

## 3. Privacy practices tab

**Single purpose:**

```
Bodi helps the user stay focused on a task they choose. It sets up the browser for that task when asked (opening, grouping and operating tabs), times the focus block, and nudges or blocks pages that are off task during the block.
```

**Permission justifications:**

| Permission | Justification |
| --- | --- |
| `storage` | Saves the pairing token for the user's Bodi session, focus settings, whether the floating Bodi is shown and recent Vision nudges in chrome.storage.local. |
| `alarms` | Ends focus blocks and breaks on time and checks every 30 seconds for requests the user sent from the Bodi website or their phone. |
| `tabs` | Opens the tabs a focus block needs, reads the active tab's title and address to tell whether it fits the user's task, and replaces an off-task tab with Bodi's block page. |
| `tabGroups` | Groups the tabs Bodi opens for a focus block under one labelled group so the workspace stays tidy. |
| `bookmarks` | Saves a page as a bookmark only when the user asks Bodi to bookmark it. |
| `notifications` | Shows focus nudges, break reminders and confirmations. |
| `scripting` | Re-injects Bodi's own bundled content script (content/browser.js) into a tab Bodi is operating if that tab was open before the extension was installed or updated. No remote or generated code is injected. |
| `debugger` | Used only while carrying out a user's request, on the one tab the request works on. It types into rich editors such as Google Docs, sends real clicks, keys and wheel scrolls where synthetic DOM events don't work (Input.insertText, Input.dispatchKeyEvent, Input.dispatchMouseEvent), keeps a background tab rendering so the user's foreground tab isn't taken over (Emulation.setFocusEmulationEnabled), and captures a screenshot of that tab when the user's request needs to see it (Page.getLayoutMetrics, Page.captureScreenshot). Bodi detaches a few seconds after the last action, and Chrome shows its "started debugging" bar the whole time. It never uses Runtime.evaluate or reads network traffic. |
| Host permission `https://bodi-shipmas.vercel.app/*` | Talks to the user's own Bodi session API: pairing, timer sync, requests from the user's phone and results of those requests. |
| Host permissions `http://*/*`, `https://*/*` | Lets Bodi re-insert its own bundled page script (content/browser.js) into tabs that were already open when the extension was installed or updated, so a user's request can work on any open tab without reloading it. The same sites are already covered by the content script below, so the install warning doesn't change. |
| Content scripts on `http://*/*` and `https://*/*` | During a focus block, reads the page title, search query, video channel, first heading and scroll/click counts to judge whether the page fits the user's task. While a user's request is running, reads the labels of links, buttons and fields (and the visible text when needed) so Bodi can click or type as asked. Idle otherwise. |

**Remote code:** No, I am not using remote code. All JavaScript, WebAssembly and models are bundled in the package. The server sends only the name and arguments of an action from a fixed list built into the extension (for example "open_tab" with a URL). The extension's CSP blocks every other network host.

**Data usage (tick these):**

- **Web history**: titles and addresses of the tabs Bodi works on, and the domain of off-task pages during a focus block.
- **User activity**: scroll, click and key-press counts during a focus block (never which keys), and Vision events such as "phone in view for 12 seconds".
- **Website content**: link, button and field labels, visible page text and, when needed, a screenshot of the tab a user's request is operating on. Sent to the Bodi backend and its AI provider for that request only; Bodi doesn't store it.

Leave unticked: personally identifiable information, health, financial, authentication, personal communications and location. The extension itself never handles the phone number; the website does.

Certify all three statements: data is not sold to third parties, is not used or transferred for purposes unrelated to the single purpose, and is not used to determine creditworthiness or for lending.

**Privacy policy URL:** https://bodi-shipmas.vercel.app/privacy

## 4. Distribution tab

- Visibility: **Unlisted** for the hackathon (only people with the link can install, and review is the same). Switch to Public later.
- Regions: all regions. Pricing: free.

## 5. Test instructions for the reviewer

```
No account or login is needed.
1. Click the Bodi toolbar icon, type a task (e.g. "Cell biology revision"), pick 15 min and press "Lock in". Bodi opens a workspace and starts the timer.
2. During the block, open https://www.youtube.com/shorts. Bodi replaces it with its "Not now. You're locked in." page and explains why.
3. Optional: open Settings from the popup, choose "Open Bodi Vision" (on the Bodi website) and turn on the camera. Everything runs locally.
Texting Bodi from a phone needs a live messaging number and is not required to review the extension.
```

## Review risks to expect

- The `debugger` permission and content scripts on all sites trigger an in-depth review. Expect several days, sometimes a few weeks. Rejections usually cite an unclear justification, so keep the wording above.
- If a reviewer flags `bookmarks` or `debugger` as unnecessary, remove the permission, bump the version and resubmit. Check that the bookmark or rich-editor typing tool reports a clear error before resubmitting.
