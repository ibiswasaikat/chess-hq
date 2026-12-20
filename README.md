# Chess Ai0 (All in 0ne)

Every kind of chess opponent in one app, plus a board to study on. It opens on a home page with its three sections, Play, Match and Analysis, and everyone you can play.

**Play** anyone from two groups:

- **Human:** 24 famous players, each in their own style and at their real rating, grouped by playstyle on two scales, attacking or patient and simplifying or complicating: Daredevils, Strikers, Chameleons, Sentinels and Grinders. Each player's card shows where they sit on that map, and **How true to life** sets how strongly their style shows: True to life (as their games show it), Clearer or Exaggerated. They are Magnus, Vishy, Gukesh, Sindarov, Kasparov, Caruana, Levon, Kramnik, Ding, Nakamura, Alireza, Arjun, Nepo, Pragg, Vidit, Fischer, Karpov, Polgár, Capablanca, Tal, Alekhine, Morphy, Petrosian and Hou Yifan.
- **Engine:** Stockfish 19, from 1320 up to full strength; Patricia 5.1, built to play as aggressively as it can, from 500 up to full strength; Rodent IV, which takes on a personality (after Tal, Karpov, Petrosian and other famous players, or a character of its own), from 800 up to full strength; Lozza 12, an engine whose network taught itself by playing itself, always at full strength; and Maia-3, which plays like a real person at any rating from 600 to 2600, mistakes included.

**Match:** players vs players. Pick any two famous players and a clock (1+0, 3+2, 5+3, 10+5 or none) and watch them play: Tal against Petrosian, Magnus against Gukesh. They think on their clocks, hurry when time runs short and can lose on time; on a clock they play as in their fast games, with none as in their classical games. Each match shows its opening and the line that reached it, each move says why it was played, and a graph shows who was better as the game went.

**Analysis:** set up any position, or load your game or a PGN, and pick what looks at it: Stockfish 19, Patricia, Rodent IV (in any of its personalities) or Lozza 12 for the best moves, Maia-3 for what people at a rating would play, or any famous player for what they would play there.

Pick anyone to see who they are and how their style shows up in your game. Everything runs on your device: no account, no ads, no internet needed after the first load.

## ▶ [Play now](https://ibiswasaikat.github.io/chess-hq/)

Works in any modern browser on iPhone, iPad, Mac, Windows and Android. The first visit downloads about 31 MB; after that it opens instantly, even offline.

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

1. Download **[Chess-Ai0-mac.zip](https://github.com/ibiswasaikat/chess-hq/releases/latest/download/Chess-Ai0-mac.zip)** and double-click it.
2. Drag **Chess Ai0** into your **Applications** folder.
3. Open it. The first time, macOS says it can't verify the app, because it isn't from the App Store. Click **Done**, then go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway**. You only do this once.

Needs macOS 13.3 or later, on Apple Silicon or Intel. Shortcuts: ⌘N new game (in Match, a new match), ⌘Z take back, ⌘F flip the board. In Match and Analysis, ← and → step through the moves.

## How it works

- **Maia-3:** [Maia-3](https://github.com/CSSLab/maia3) is a neural network trained on millions of human games to predict what a player of a given rating would play. It runs in the browser with ONNX Runtime and powers the Maia engine and all the famous players.
- **Stockfish:** Stockfish 19, the lite single-threaded build from [stockfish.js](https://github.com/nmrugg/stockfish.js), loaded only when you play it. Below full strength it uses Stockfish's own strength setting (UCI_Elo, 1320 to 3190), which is measured against other engines, so it plays tougher than a person with the same rating. After each move you see its top lines and how it scored them.
- **Patricia:** [Patricia 5.1](https://github.com/Adam-Kulju/Patricia) by Adam Kulju, built to be the most aggressive engine there is: its network was trained on data filtered for aggressive play, its search rewards giving up material, and it avoids draws it thinks it can dodge. On Stefan Pohl's [aggression list](https://www.sp-cc.de/eas-ratinglist.htm) it scores more than twice Stockfish, and at full strength it is rated about 3500 in blitz on the CCRL list. Below full strength it uses its own skill levels (500 to 3000 on its own scale): it searches its five best moves and picks among them, letting small slips add up the way a person's do, and still favours a sacrifice. Its networks are built into the WebAssembly file, so it is about 5 MB.
- **Rodent IV:** [Rodent IV](https://github.com/nescitus/rodent-iv) by Pawel Koziol and Bernhard C. Maerz. Its personalities are files of evaluation weights (what the pieces are worth, how much it cares about attack, mobility, pawns or space), written by its authors and fans after famous players or as characters; they are impressions, not copies. Below full strength it thinks slower and blurs its judgement (UCI_Elo, 800 to 2800). Its opening books are left out (about 30 MB), so it plays the opening from its own search. A personality cannot be fully undone, so changing it starts a fresh engine.
- **Built for the browser:** Patricia and Rodent are C++ engines. [`tools/engines`](tools/engines) builds both, from pinned versions of their source, into single-threaded WebAssembly workers that speak UCI like Stockfish's. Because a search runs on the worker's own thread, they cannot hear a stop request mid-search, so stopping one ends its worker, like Lozza.
- **Lozza:** [Lozza 12](https://github.com/op12no2/lozza) by Colin Jenkins, a chess engine written in JavaScript. Its network began from random weights and learned only from its own games, about a billion positions. It has no strength setting, so it always plays at full strength. Lozza only notices a stop request between search depths, so stopping it ends its worker and the next search starts a fresh one.
- **Playstyles:** the five styles and who is in each are set in `players.js`, by how each player is known to play. They label players everywhere and draw the map in each player's card. The measured part of a style is separate: the habits learned from their games, below.
- **Mistakes:** it picks among the moves a person might play rather than always the best one, tuned so its serious mistakes are about as common as real players' at that rating.
- **Famous styles:** each move is described by 46 traits (sacrifices, trades, pawn storms, king attacks, quiet moves and so on). From up to 50,000 positions of each player's real games, the app learns what all 24 players share and what is each one's own: Alekhine, Morphy and Tal offer pawns about three times as often as Petrosian and Karpov, who play more quiet moves. True to life plays that style as learned and picks among their likely moves with the variety of their real games (their real move is the likeliest one only about half the time). Clearer turns their own part up to twice its strength; Exaggerated to three times, and plays their likeliest moves more surely, so the style shows in every game. Each player also has an opening book of the moves they actually played, up to move 15 (move 20 after player training). The games come from [PGN Mentor](https://www.pgnmentor.com), and Vidit's from the [Lichess broadcast database](https://database.lichess.org/#broadcasts). None of these players is involved with this app. The scripts that build the styles are in [`tools/styles`](tools/styles). A player's style can also differ by phase: the opening, middlegame and endgame each get their own, for players where that predicts their real moves better than one style for the whole game.
- **Player training:** a small backend you run on your own Mac ([`backend`](backend)) adds a **Player training** panel to the home page.
  - **Refresh games** keeps a game base of every famous player's games up to date from PGN Mentor and the Lichess broadcast database. Lichess games are matched by FIDE ID, so a namesake is never mixed in.
  - **Train players** rebuilds every style and opening book from it, so the bots keep up with how the players play now. It also learns, for each player, how their choices change on a fast clock and when they are behind or ahead, and for players still active, gives their recent games more weight. Each of these is kept only where it predicts their real moves better on games held out of training. Their opening books are split into classical and fast games. Their habits are counted too: how often and how soon they agree draws, and how lost they are when they resign. Play and Match use them.
  - **Each player** shows, in positions the bot never trained on, how often its first choice is the move they really made and the typical chance it gives that move, next to Maia-3 alone, and what else their style adjusts for.

  The Mac app built by `build-mac.sh` starts the backend itself. The GitHub Pages site can't run it, so there the panel only explains how to start it.
- **Real strength:** each famous player starts at their real rating: their peak FIDE rating, or Arpad Elo's 1978 estimate for Morphy, Capablanca and Alekhine, who played before official ratings existed. Maia-3 alone barely gets stronger above about 2400, so from 1600 up, Stockfish checks a famous player's likeliest moves while it thinks. Moves that lose more than a player of that rating would let slip become much less likely, with more room for the moves most typical of them and for risky ones when the player was a risk-taker. After each move you see why it was chosen: their book, what their style added, and Stockfish's verdict.
- **Match:** each side chooses its moves exactly as it does when you play it. A second Stockfish scores every position for the evaluation bar, the graph and the move list. The graph plots each side's chances from that score, the scale Lichess uses. On a clock, each side takes a share of its remaining time for a move, as Play's famous players do: quick on book moves and obvious replies, slower when several moves look good. It plays worse under 20 seconds and loses when its time runs out (a draw if the other side has only its king). Players resign after three hopeless moves in a row, but not while the other side is about to run out of time. They agree a draw in level games, as people do. After player training, both follow each player's own habits: how far down they resign, and from which move and how readily they agree draws. The opening is named from the [Lichess opening list](https://github.com/lichess-org/chess-openings) (public domain) by the position reached, so a transposition still gets the right name; the scripts that build it are in [`tools/openings`](tools/openings). Leaving the Match section pauses the match, and any moment opens in Analysis.
- **Analysis:** its own engines, separate from the ones you play, analyse live and shows up to five lines with arrows and an evaluation bar. Moves you try become variations, and you can copy the whole tree as PGN.
- **Thinking time:** quick on obvious moves and recaptures, slower when several moves look good, and it hurries when its clock runs low.

## For developers

The whole game is the static site in [`HumanChess/web`](HumanChess/web): no build step. To run it locally, serve that folder over http, for example `python3 -m http.server -d HumanChess/web`, and open http://localhost:8000.

- **Player training:** `python3 backend/server.py --open` serves the app with the live training panel, and the Mac app built by `build-mac.sh` starts the same server itself; see [its README](backend/README.md). `python3 backend/train.py publish` copies the trained styles into `HumanChess/web` for the site.
- **Patricia and Rodent** are built from their source by [`tools/engines/build.sh`](tools/engines), which needs Emscripten; see [its README](tools/engines/README.md). The built files are committed, so you only need it to update them.
- **If you change any file in `HumanChess/web`,** change `VERSION` in `sw.js` too, or installed copies keep the old files. A new file also has to be added to the `FILES` list there.
- **Web app:** every push to `main` that touches `HumanChess/web` republishes it to GitHub Pages ([workflow](.github/workflows/pages.yml)).
- **Mac app:** publishing a GitHub release builds the Mac app and attaches `Chess-Ai0-mac.zip` to it ([workflow](.github/workflows/release-mac.yml)). To build it locally, run `bash release-mac.sh` (the zip lands in `dist/`), or `bash build-mac.sh` to build and install it straight into your Applications folder. Both need only Apple's free Command Line Tools.
- **iPhone or iPad from Xcode:** open `HumanChess.xcodeproj`, choose your Apple ID as the Team under **Signing & Capabilities**, connect the device and press ⌘R. With a free Apple ID the app stops opening after 7 days until you run it again.

[`HumanChessApp.swift`](HumanChess/HumanChessApp.swift) is the native wrapper: a SwiftUI window with a web view that loads the bundled `web` folder.

## Licences

The human-move network is Maia-3 by the CSSLab at the University of Toronto, whose repository is AGPL-3.0, and the pieces are GPL, so this app's source is public here. Stockfish is GPL-3.0: its source is at [official-stockfish/Stockfish](https://github.com/official-stockfish/Stockfish), and the browser build used here is from [nmrugg/stockfish.js](https://github.com/nmrugg/stockfish.js). Patricia is MIT and Rodent IV is GPL-3.0; their sources are at [Adam-Kulju/Patricia](https://github.com/Adam-Kulju/Patricia) and [nescitus/rodent-iv](https://github.com/nescitus/rodent-iv), and the changes made to build them for the browser are in [`tools/engines`](tools/engines). Lozza is free to use as its author's licence says (in [`licenses`](licenses) and beside the engine). Other parts: chess.js (BSD-2), ONNX Runtime (MIT) and the Gabarito font (OFL-1.1). Full texts are in [`licenses`](licenses).
