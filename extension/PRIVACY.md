# Bodi extension privacy

**Camera (Bodi Vision).** Off by default. It turns on only after you click "Start monitoring" on the Bodi Vision page and allow camera access. Frames are analysed in memory on your computer with MediaPipe models bundled in the extension, then discarded. No video, images, faces or landmarks are uploaded, stored or logged. No face recognition, identity recognition or emotion inference. Pause or Stop turns the camera off.

**What is sent to Bodi (only when you pair with a session):** event type, time, and small fields: `phone_detected` with a confidence (0–1) and a duration in seconds; `browser_distraction` with a domain name only (never a full URL); session start/break/stop; and a heartbeat saying whether Vision is on. Sent to https://usebodi.vercel.app/api over HTTPS.

**Stored locally:** your pairing token, Vision settings and a short list of recent nudges, in `chrome.storage.local`. Unpair removes the token.

**Not collected:** browsing history, page content, keystrokes, audio, contacts. No ads, no selling of data.

The extension's content security policy only allows network connections to usebodi.vercel.app; the MediaPipe library's optional usage-logging call is blocked by that policy.
