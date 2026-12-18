# Human Chess

Chess against an opponent that plays like a person, at a rating you choose or in the style of 12 famous players.
One codebase: the game is the `HumanChess/web` folder, and `HumanChess/HumanChessApp.swift` wraps it as a real iPhone, iPad and Mac app. Everything runs on the device, with no internet needed.

## Mac

In Terminal, go to this folder and run:

```
bash build-mac.sh
```

It builds the app, puts it in the Applications folder in your home folder, and opens it. It needs macOS 13.3 or later and Apple's free Command Line Tools. If they're missing, the script starts their installer; run it again afterwards.

Shortcuts: ⌘N new game, ⌘Z take back, ⌘F flip the board.

## iPhone or iPad (iOS 16.4 or later)

1. Install Xcode from the App Store and open `HumanChess.xcodeproj`.
2. Click **HumanChess** in the sidebar, open **Signing & Capabilities**, and choose your Apple ID as the Team.
3. Connect the iPhone by cable, pick it at the top of the window, and press ⌘R.
4. If the iPhone asks, turn on Developer Mode (Settings > Privacy & Security), and trust your own certificate (Settings > General > VPN & Device Management).

With a free Apple ID the app stops opening after 7 days, until you press ⌘R again. A paid Apple Developer account extends that to a year.

## Any other device, or iPhone without Xcode

Put the `HumanChess/web` folder on any https host (Vercel, for example) as a plain static site, with no build step. Open the address once, then:

- iPhone: Safari > Share > Add to Home Screen
- Mac: Safari > File > Add to Dock
- Android or Windows: Chrome menu > Install

The first visit downloads about 28 MB. After that it works offline. If you change any file, change `VERSION` in `sw.js` too.

## Licences

The human-move network is Maia-3 by the CSSLab at the University of Toronto, whose repository is AGPL-3.0, and the pieces are GPL. Personal use is fine. If you share or host the app, share its source code too. These licences are a known problem on Apple's App Store, so get advice before submitting it there. Full texts are in `licenses`.
