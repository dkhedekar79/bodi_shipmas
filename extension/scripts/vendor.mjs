// Copies the MediaPipe Tasks Vision bundle and WASM into vendor/ so the extension
// never loads remote code (MV3 forbids it). Run after `npm install`.
import { cpSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules/@mediapipe/tasks-vision");
const out = join(root, "vendor/mediapipe");
mkdirSync(join(out, "wasm"), { recursive: true });
cpSync(join(src, "vision_bundle.mjs"), join(out, "vision_bundle.mjs"));
cpSync(join(src, "LICENSE"), join(out, "LICENSE"));
// Only the classic (non-module) loader is used: FilesetResolver.forVisionTasks(path) picks vision_wasm_internal.*
for (const f of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) cpSync(join(src, "wasm", f), join(out, "wasm", f));
console.log("vendored @mediapipe/tasks-vision into", out);
