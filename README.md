# Human Chess

Chess against an opponent that plays like a person, at a rating you choose (600 to 2600) or in the style of one of 12 famous players: Magnus, Vishy, Tal, Fischer, Kasparov, Karpov, Capablanca, Alekhine, Morphy, Petrosian, Polgar and Nakamura.

It makes the kind of mistakes real players make at that rating, takes longer over hard moves, and has a face that reacts to the game. Everything runs on your device: no account, no ads, no internet needed after the first load.

## ▶ [Play now](https://ibiswasaikat.github.io/chess-hq/)

Works in any modern browser on iPhone, iPad, Mac, Windows and Android. The first visit downloads about 28 MB; after that it opens instantly, even offline.

## Install it as an app

Open the [Play now](https://ibiswasaikat.github.io/chess-hq/) link once, then:

| Device | How |
| --- | --- |
| iPhone or iPad | In Safari, tap **Share**, then **Add to Home Screen** |
| Mac (Safari) | **File → Add to Dock** |
| Android | Chrome menu **⋮ → Install app** (or **Add to Home screen**) |
| Windows, Linux or Mac (Chrome or Edge) | Click the install icon at the right end of the address bar |

It then gets its own icon, opens full screen and works offline.

### Mac app (optional)

Prefer a real Mac app with menus and keyboard shortcuts?

1. Download **[Human-Chess-mac.zip](https://github.com/ibiswasaikat/chess-hq/releases/latest/download/Human-Chess-mac.zip)** and double-click it.
2. Drag **Human Chess** into your **Applications** folder.
3. Open it. The first time, macOS says it can't verify the app, because it isn't from the App Store. Click **Done**, then go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway**. You only do this once.

Needs macOS 13.3 or later, on Apple Silicon or Intel. Shortcuts: ⌘N new game, ⌘Z take back, ⌘F flip the board.

## How it works

- **Moves:** [Maia-3](https://github.com/CSSLab/maia3), a neural network trained on millions of human games to predict what a player of a given rating would play, running in the browser with ONNX Runtime.
- **Mistakes:** it picks among the moves a person might play rather than always the best one, tuned so its serious mistakes are about as common as real players' at that rating.
- **Famous styles:** each move is described by 44 traits (sacrifices, trades, pawn storms, king attacks and so on). Each player has weights learned from their real games, plus an opening book of the moves they actually played. The styles borrow habits, not strength, and none of those players is involved.
- **Thinking time:** quick on obvious moves and recaptures, slower when several moves look good, and it hurries when its clock runs low.

## For developers

The whole game is the static site in [`HumanChess/web`](HumanChess/web): no build step. To run it locally, serve that folder over http, for example `python3 -m http.server -d HumanChess/web`, and open http://localhost:8000.

- **If you change any file in `HumanChess/web`,** change `VERSION` in `sw.js` too, or installed copies keep the old files. A new file also has to be added to the `FILES` list there.
- **Web app:** every push to `main` that touches `HumanChess/web` republishes it to GitHub Pages ([workflow](.github/workflows/pages.yml)).
- **Mac app:** publishing a GitHub release builds the Mac app and attaches `Human-Chess-mac.zip` to it ([workflow](.github/workflows/release-mac.yml)). To build it locally, run `bash release-mac.sh` (the zip lands in `dist/`), or `bash build-mac.sh` to build and install it straight into your Applications folder. Both need only Apple's free Command Line Tools.
- **iPhone or iPad from Xcode:** open `HumanChess.xcodeproj`, choose your Apple ID as the Team under **Signing & Capabilities**, connect the device and press ⌘R. With a free Apple ID the app stops opening after 7 days until you run it again.

[`HumanChessApp.swift`](HumanChess/HumanChessApp.swift) is the native wrapper: a SwiftUI window with a web view that loads the bundled `web` folder.

## Licences

The human-move network is Maia-3 by the CSSLab at the University of Toronto, whose repository is AGPL-3.0, and the pieces are GPL, so this app's source is public here. Other parts: chess.js (BSD-2), ONNX Runtime (MIT) and the Gabarito font (OFL-1.1). Full texts are in [`licenses`](licenses).
