# Bodi extension privacy

**Pages you visit (during a focus block only).** To tell a revision video from a random one, Bodi reads a page's title, search query, video channel, first heading and description, and counts scrolling, clicks and key presses (never which keys or what you type). This is judged inside your browser. Only for pages the local rules can't decide, and only if "Ask Bodi's AI" is on, the title, search, channel and site name (not the full URL or page content) are sent to the Bodi backend for a verdict. When a page is off task, your session receives the domain only. Outside a focus block the page reader does nothing.

**Asking Bodi to do things (the agent).** Only when you send Bodi a request (popup, website or text), your request goes to the Bodi backend and its configured AI provider (ElevenLabs, Groq or Nebius Token Factory), which picks browser actions from a fixed list (open apps, pages and searches, new Google Docs, Slides or Sheets, Gmail drafts and calendar events for you to send or save, group, pin, mute or close tabs, block or allow sites, reminders, timers). To act on your tabs it may look at their titles and addresses (without query strings) and the same few page fields listed above; those go to the backend and model for that request only and are not stored. Closing tabs always asks you first. Bodi cannot type into pages, log in, buy anything or read page content.

**Camera (Bodi Vision).** Off by default. It turns on only after you click "Start monitoring" on the Bodi Vision page and allow camera access. Frames are analysed in memory on your computer with MediaPipe models bundled in the extension, then discarded. No video, images, faces or landmarks are uploaded, stored or logged. Bodi measures head angle and eye direction from face landmarks; there is no face recognition, identity recognition or emotion inference. Calibration saves only a few angle ranges in your browser. Pause or Stop turns the camera off.

**What is sent to Bodi (only when you pair with a session):** event type, time, and small fields: `phone_detected` or `attention_drift` with a confidence (0–1) and a duration in seconds; `browser_distraction` with a domain name only (never a full URL); and, if the AI option is on, page title/search/channel for unclear pages as described above; session start/break/stop; and a heartbeat saying whether Vision is on. Sent to https://bodi-shipmas.vercel.app/api over HTTPS.

**Stored locally:** your pairing token, Vision settings and a short list of recent nudges, in `chrome.storage.local`. Unpair removes the token.

**Not collected:** browsing history (beyond the open tabs described above, and only when you ask Bodi to act), page content, keystrokes, audio, contacts. No ads, no selling of data.

The extension's content security policy only allows network connections to bodi-shipmas.vercel.app; the MediaPipe library's optional usage-logging call is blocked by that policy.
