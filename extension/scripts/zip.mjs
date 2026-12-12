// Builds dist/bodi-extension.zip: exactly what Chrome needs (manifest at the root),
// without dev files. Upload this to the Chrome Web Store, or unzip it and "Load unpacked".
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist/bodi-extension.zip");
const include = ["manifest.json", "background.js", "lib", "popup", "studio", "vision", "blocked", "options", "confirm", "content", "shared", "fonts", "icons", "art", "models", "vendor", "INSTALL.txt", "PRIVACY.md"];
mkdirSync(join(root, "dist"), { recursive: true });
rmSync(out, { force: true });
execFileSync("zip", ["-qr9X", out, ...include, "-x", "*.DS_Store"], { cwd: root, stdio: "inherit" });
const v = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8")).version;
console.log(`built ${out} (v${v}, ${(statSync(out).size / 1e6).toFixed(1)} MB)`);
