#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
build_dir="${BODI_BUILD_DIR:-$PWD/.build}"
app="$build_dir/Bodi Pet.app"
resources="$app/Contents/Resources"
art="$PWD/../web/public/bodi"
mkdir -p "$app/Contents/MacOS" "$resources" "$build_dir/Bodi.iconset"

for mood in watch amused focus proud celebrate sleepy; do
  sips -s format png "$art/mood/mood-$mood-256.webp" --out "$resources/$mood.png" >/dev/null
done

for size in 16 32 128 256 512; do
  sips -z "$size" "$size" -s format png "$art/brand/brand-app-icon.webp" \
    --out "$build_dir/Bodi.iconset/icon_${size}x${size}.png" >/dev/null
  double=$((size * 2))
  sips -z "$double" "$double" -s format png "$art/brand/brand-app-icon.webp" \
    --out "$build_dir/Bodi.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$build_dir/Bodi.iconset" -o "$resources/Bodi.icns"

cp Info.plist "$app/Contents/"
swiftc -swift-version 6 -O -target "$(uname -m)-apple-macosx26.0" \
  Sources/*.swift -o "$app/Contents/MacOS/BodiPet"
codesign --force --sign - "$app"
printf '%s\n' "$app"
if [[ "${1:-}" == "--open" ]]; then
  open "$app"
fi
