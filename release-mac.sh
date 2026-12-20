#!/bin/bash
# Builds a Chess AI0.app that runs on both Apple Silicon and Intel Macs, and zips it for a GitHub release.
# Output: dist/Chess-AI0-mac.zip. Needs Apple's free Command Line Tools (or Xcode).
set -euo pipefail
cd "$(dirname "$0")"

out=dist
app="$out/Chess AI0.app"
rm -rf "$out"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"

echo "Building…"
for arch in arm64 x86_64; do
  xcrun swiftc -O -parse-as-library -target "$arch-apple-macos13.3" AI0/AI0App.swift -o "$out/AI0-$arch"
done
lipo -create "$out/AI0-arm64" "$out/AI0-x86_64" -output "$app/Contents/MacOS/AI0"
rm "$out/AI0-arm64" "$out/AI0-x86_64"

cp mac/Info.plist "$app/Contents/Info.plist"
cp mac/AppIcon.icns "$app/Contents/Resources/AppIcon.icns"
cp -R AI0/web "$app/Contents/Resources/web"
xattr -cr "$app"
codesign --force --sign - "$app"   # ad-hoc signature: runs anywhere after "Open Anyway"

ditto -c -k --keepParent "$app" "$out/Chess-AI0-mac.zip"
echo "Done: $out/Chess-AI0-mac.zip"
