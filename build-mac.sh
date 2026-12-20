#!/bin/bash
# Builds Chess AI0 for this Mac and puts it in the Applications folder in your home folder.
# Needs only Apple's free Command Line Tools, not the full Xcode.
set -euo pipefail
cd "$(dirname "$0")"

if [[ "$(uname)" != Darwin ]]; then echo "Run this on a Mac."; exit 1; fi
if ! xcrun --find swiftc >/dev/null 2>&1; then
  echo "Installing Apple's Command Line Tools. When that finishes, run this again."
  xcode-select --install || true
  exit 1
fi

build="$(mktemp -d)/Chess AI0.app"
mkdir -p "$build/Contents/MacOS" "$build/Contents/Resources"
echo "Building…"
xcrun swiftc -O -parse-as-library -target "$(uname -m)-apple-macos13.3" AI0/AI0App.swift -o "$build/Contents/MacOS/AI0"
cp mac/Info.plist "$build/Contents/Info.plist"
cp mac/AppIcon.icns "$build/Contents/Resources/AppIcon.icns"
cp -R AI0/web "$build/Contents/Resources/web"
pwd > "$build/Contents/Resources/backend-source.txt"   # so the app can run the player training backend from this folder
xattr -cr "$build"                       # drop the "downloaded from the internet" marks
codesign --force --sign - "$build"       # signed for this Mac only

mkdir -p "$HOME/Applications"
# A fresh copy each time. This also renames an older "Chess Ai0.app": names that differ only in capitals are the same
# file on a Mac, so copying over it would keep the old spelling. Games and settings live outside the app and stay.
rm -rf "$HOME/Applications/Chess AI0.app"
ditto "$build" "$HOME/Applications/Chess AI0.app"
echo "Done: ~/Applications/Chess AI0.app"
open "$HOME/Applications/Chess AI0.app"
