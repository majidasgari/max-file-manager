#!/usr/bin/env bash
# Regenerates the PNG icons the main process hands to `BrowserWindow` from the bundled Pure set.
# The app icon is Dolphin; each standalone window (gallery/editor/music/video) gets its own so the
# taskbar tells them apart. Run after changing a source SVG: ./scripts/build-icons.sh
set -euo pipefail
cd "$(dirname "$0")/.."

command -v rsvg-convert >/dev/null || {
  echo "rsvg-convert is required (librsvg2-bin)" >&2
  exit 1
}

SET=src/renderer/src/assets/pure/set/apps
icon() { rsvg-convert -w 512 -h 512 -o "build/$1.png" "$SET/$2"; }

icon icon org.kde.dolphin.svg
icon icon-gallery gwenview.svg
icon icon-editor kate.svg
icon icon-music elisa.svg
icon icon-video mpv.svg
icon icon-epub bookreader.svg

ls -l build/icon.png build/icon-*.png
