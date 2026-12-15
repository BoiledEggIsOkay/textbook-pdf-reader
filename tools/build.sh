#!/bin/sh
# Rebuilds the generated assets next to index.html:
#   tailwind.css  - precompiled Tailwind (only the classes index.html uses)
#   icons.js      - only the Lucide icons index.html uses
# Run after adding new Tailwind classes or new data-lucide icons to index.html.
# Downloads pinned tool versions into tools/.cache on first run (no Node.js needed).
set -eu
TAILWIND_VERSION=3.4.19
LUCIDE_VERSION=1.91.0

ROOT=$(cd "$(dirname "$0")/.." && pwd)
CACHE="$ROOT/tools/.cache"
mkdir -p "$CACHE"

case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) TW_ASSET=tailwindcss-macos-arm64 ;;
  Darwin-x86_64) TW_ASSET=tailwindcss-macos-x64 ;;
  Linux-x86_64) TW_ASSET=tailwindcss-linux-x64 ;;
  Linux-aarch64) TW_ASSET=tailwindcss-linux-arm64 ;;
  *) echo "Unsupported platform for the Tailwind standalone CLI" >&2; exit 1 ;;
esac

TW="$CACHE/tailwindcss-$TAILWIND_VERSION"
if [ ! -x "$TW" ]; then
  echo "Downloading Tailwind CLI v$TAILWIND_VERSION..."
  curl -fsSL -o "$TW" "https://github.com/tailwindlabs/tailwindcss/releases/download/v$TAILWIND_VERSION/$TW_ASSET"
  chmod +x "$TW"
fi

LUCIDE="$CACHE/lucide-static-$LUCIDE_VERSION"
if [ ! -d "$LUCIDE" ]; then
  echo "Downloading lucide-static v$LUCIDE_VERSION..."
  mkdir -p "$LUCIDE"
  curl -fsSL "https://registry.npmjs.org/lucide-static/-/lucide-static-$LUCIDE_VERSION.tgz" | tar xz -C "$LUCIDE" --strip-components=1
fi

cd "$ROOT"
"$TW" -c tools/tailwind.config.js -i tools/tailwind.input.css -o tailwind.css --minify
python3 tools/build_icons.py "$LUCIDE" index.html icons.js
echo "Done."
