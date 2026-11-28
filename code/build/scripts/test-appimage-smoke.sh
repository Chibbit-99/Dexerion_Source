#!/usr/bin/env bash
# The mounted FUSE path belongs on real desktop machines. CI verifies the
# genuine AppImage launcher/payload through the supported non-FUSE fallback.
set -euo pipefail
if [[ "$#" != 1 || "$1" != *.AppImage || ! -s "$1" ]]; then
  echo 'Usage: test-appimage-smoke.sh path/to/Dexerion.AppImage' >&2
  exit 2
fi
archive="$(realpath "$1")"
chmod +x "$archive"
APPIMAGE_EXTRACT_AND_RUN=1 DEX_E2E_PACKAGED_EXECUTABLE="$archive" \
  xvfb-run -a ./node_modules/.bin/playwright test e2e/appimage-smoke.spec.js
