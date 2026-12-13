# Bodi extension privacy

**Pages you visit (during a focus block only).** To tell a revision video from a random one, Bodi reads a page's title, search query, video channel, first heading and description, and counts scrolling, clicks and key presses (never which keys or what you type). This is judged inside your browser. Only for pages the local rules can't decide, and only if "Ask Bodi's AI" is on, the title, search, channel and site name (not the full URL or page content) are sent to the Bodi backend for a verdict. When a page is off task, your session receives the domain only. Outside a focus block the page reader does nothing.

**Asking Bodi to do things (the agent).** When you send Bodi a request from the popup, website or your linked phone, the request goes to the Bodi backend and its configured AI provider (ElevenLabs, Groq or Nebius Token Factory). The provider chooses from a fixed list of browser actions. To answer a request about a tab or interact with it, Bodi may send its title, address without query parameters, and a limited set of page metadata, headings, control labels and link addresses without queries or fragments to the backend and model. Bodi can open tabs in the background, follow links, expand disclosures and click buttons. Closing tabs asks for approval on the laptop.

**Camera (Bodi Vision).** Off by default. It turns on only after you click "Start monitoring" on the Bodi Vision page and allow camera access. Frames are analysed in memory on your computer with MediaPipe models bundled in the extension, then discarded. No video, images, faces or landmarks are uploaded, stored or logged. Bodi measures head angle and eye direction from face landmarks; there is no face recognition, identity recognition or emotion inference. Calibration saves only a few angle ranges in your browser. Pause or Stop turns the camera off.

**What is sent to Bodi (only when you pair with a session):** event type, time, and small fields: `phone_detected` or `attention_drift` with a confidence (0–1) and a duration in seconds; `browser_distraction` with a domain name only (never a full URL); and, if the AI option is on, page title/search/channel for unclear pages as described above; session start/break/stop; and a heartbeat saying whether Vision is on. Sent to https://bodi-shipmas.vercel.app/api over HTTPS.

**Stored locally:** your pairing token, Vision settings and a short list of recent nudges, in `chrome.storage.local`. Unpair removes the token.

**Not collected:** browsing history (beyond the open tabs described above, and only when you ask Bodi to act), full page text, form input contents, keystrokes, audio, contacts. No ads, no selling of data.

The extension's content security policy only allows network connections to bodi-shipmas.vercel.app; the MediaPipe library's optional usage-logging call is blocked by that policy.
