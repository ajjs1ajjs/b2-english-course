#!/bin/bash
# Builds the macOS app bundle. Must run on macOS (PyInstaller cannot cross-compile).
# Usage: tools/build_app_macos.sh [arm64|universal2]
set -euo pipefail
cd "$(dirname "$0")/.."

ARCH="${1:-arm64}"
if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "This script must run on macOS." >&2
  exit 1
fi

python3 -m PyInstaller \
  --noconfirm --clean --windowed \
  --name "B2 English Course" \
  --icon "app/icon.icns" \
  --add-data "app:app" \
  --add-data "dist:dist" \
  --add-data "VERSION:." \
  --osx-bundle-identifier "com.b2english.course" \
  --target-arch "$ARCH" \
  --distpath "portable/macos" \
  --workpath "build/pyinstaller-macos" \
  --specpath "build" \
  app.py

# Ad-hoc signature: fine for personal use, not for notarized distribution.
codesign --force --deep --sign - "portable/macos/B2 English Course.app" || true

echo "Done: portable/macos/B2 English Course.app ($ARCH)"
