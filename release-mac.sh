#!/bin/bash
# Builds a Human Chess.app that runs on both Apple Silicon and Intel Macs, and zips it for a GitHub release.
# Output: dist/Human-Chess-mac.zip. Needs Apple's free Command Line Tools (or Xcode).
set -euo pipefail
cd "$(dirname "$0")"

out=dist
app="$out/Human Chess.app"
rm -rf "$out"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"

echo "Building…"
for arch in arm64 x86_64; do
  xcrun swiftc -O -parse-as-library -target "$arch-apple-macos13.3" HumanChess/HumanChessApp.swift -o "$out/HumanChess-$arch"
done
lipo -create "$out/HumanChess-arm64" "$out/HumanChess-x86_64" -output "$app/Contents/MacOS/HumanChess"
rm "$out/HumanChess-arm64" "$out/HumanChess-x86_64"

cp mac/Info.plist "$app/Contents/Info.plist"
cp mac/AppIcon.icns "$app/Contents/Resources/AppIcon.icns"
cp -R HumanChess/web "$app/Contents/Resources/web"
xattr -cr "$app"
codesign --force --sign - "$app"   # ad-hoc signature: runs anywhere after "Open Anyway"

ditto -c -k --keepParent "$app" "$out/Human-Chess-mac.zip"
echo "Done: $out/Human-Chess-mac.zip"
