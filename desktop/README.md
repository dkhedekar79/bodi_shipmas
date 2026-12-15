# Bodi Pet for macOS

Bodi floats over your apps. On a Mac with Bodi Pet installed, **Ask Bodi** on the website opens it and **Put Bodi away** hides it. Click the mascot to chat, drag it anywhere on your screen, and press Escape to close the bubble. The headphones icon in the menu bar opens chat, hides Bodi, or quits the app.

Build and launch from this folder with `./build.sh --open`. The build uses the macOS 26 SDK or later and bundles the mascot art from the web app. Finder can reopen `.build/Bodi Pet.app` after you quit. The local build is ad-hoc signed.

Natural-language chat uses Bodi’s hosted ElevenLabs integration in a separate guest session. The ElevenLabs API key stays on the server. Recent messages and the timer status are sent for context. The desktop pet keeps the visible chat in memory.

Use **Connect dashboard** in Bodi Pet to link your existing Bodi workspace. Open the approval page in the browser profile that already shows your dashboard and check that the code matches the pet. When you approve, the pet saves its workspace credential in macOS Keychain. **Disconnect dashboard** in the menu bar revokes this credential.

A linked pet uses the shared workspace timer. Try “just start a lock in for 25 mins” from the pet and the dashboard will show that countdown. Timer changes from the dashboard also show on the pet. If Chrome is available, it applies timer changes through the existing command queue. Desktop chat history stays in the pet.

Dashboard linking requires the web routes from this checkout. For local testing set `BODI_DASHBOARD_URL=http://127.0.0.1:<port>` when running the app executable. The hosted ElevenLabs chat continues to use the production provider.
