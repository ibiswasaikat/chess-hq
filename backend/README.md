# Player training

This folder adds a backend that runs on your Mac. It keeps a **game base**, every famous player's real games in one file, up to date. It also **trains** the players' bots from those games so they play more like the real players. You use both from the **Player training** panel on the app's home page.

## Start it

**In the Mac app:** nothing to do. The app built by `bash build-mac.sh` starts the backend itself when it opens. It runs it from this `chess-hq` folder, so build the app again if you move the folder. If a backend is already running (from Terminal, say), the app uses that one. Quitting the app stops a backend it started, along with any refresh or training running in it.

**In your browser:** in Terminal, from the `chess-hq` folder:

```sh
python3 backend/server.py --open
```

That opens http://127.0.0.1:8765, which is the whole app plus the live panel. Press Ctrl-C in Terminal to stop the server.

The server needs Python 3.14 or later. That's the version from python.org, already on this Mac.

**Where the panel works:** in the Mac app you build yourself, and in your browser at that address. The GitHub Pages site, and a Mac app downloaded from a release, can't reach a backend, so their panel only explains how to start it.

The app and the browser use the same server, game base and trained styles, so a training started in one shows its progress in the other. The app's backend writes its log to `data/app-server.log`.

## The panel

- **Refresh games** fetches what's new from two sources:
  - Each player's file on [PGN Mentor](https://www.pgnmentor.com/files.html#players), downloaded again only when it has changed.
  - The [Lichess broadcast database](https://database.lichess.org/#broadcasts) (CC0), one file per month of top tournaments. Each month is read once, and read again only for players added since, so a new player gets their games from every month.

  The first refresh takes the longest: it reads every month since January 2021, about 70 files of 3 to 25 MB. Later refreshes only download what changed.

  A download that stalls is retried over a fresh connection and carries on where it stopped. A source that still can't be read is skipped, the panel names it, and the next refresh tries it again.
- **Train players** rebuilds every player's style and opening book from the game base. The first run takes about 20 minutes; later runs redo the slow part only for players with new games. Once the player network is made, it also learns new or changed players' codes for it and their styles on top of it.
- **Retrain network** (Macs with Apple silicon) makes the **player network** again: Maia-3 retrained on all the famous players' games, with a code of 128 numbers learned for each player in place of a rating, so each bot's moves start from a network that has seen how that player chooses. It takes about two hours on the Mac's graphics chip, then trains the players on it. The first time it also adds PyTorch (about 400 MB) to the training tools. Retrain it now and then, such as after adding players; click twice to start it.
- **Each player** shows, for every player:
  - how many games they have, and how many are new since the last training;
  - **how like them the bot is;**
  - **what else their style adjusts for:** their own code on the player network, the phase of the game, the clock, being behind or ahead, and their best years or recent games, wherever training kept them.

  **How likeness is measured:** a tenth of each player's positions are held out of training. For those positions the panel shows two things, each next to Maia-3 alone at 2600:
  - **First choice was theirs:** how often the trained bot's first choice is the move the player really made, playing Authentic (the app's default).
  - **Chance given to their move:** the typical chance the bot gives the move they really made. This is what training improves most. The style shifts weight between moves Maia already likes, so the first choice rarely changes. In the first training, the first choice matched as often as Maia alone (55% on average), and the chance rose for 23 of the 24 players, by about 1 to 3% (Tal's from 25.9% to 26.5%).
- **While either runs,** the Mac doesn't go to sleep by itself. Closing the lid still sleeps it, and that pauses the job.
- **New styles ready: reload to play them** appears after training. The page reads the styles once, so the bots switch to the new styles when you reload.

## What training does

The steps are the ones in [`tools/styles`](../tools/styles), run on the game base:

1. **Maia-3's view** of up to 50,000 of each player's positions, at 2600.
2. **Move descriptions:** every legal move in those positions, described by the app's own `style.js` with 46 traits (sacrifices, trades, pawn storms and so on). This runs in `jsc`, the JavaScript engine built into macOS, so nothing else needs installing, and learning and playing use the same code.
3. **Opening book:** the positions they reached at least twice in the first 40 plies, and the moves they chose there, for classical and fast games apart. For players still active, older games count less (half as much every 6 years).
4. **Style:** the trait weights that best predict the moves they really played. The trainer fits them for the whole game, then separately for the opening (to move 15), the middlegame and the endgame (26 points of pieces or fewer).
   - **When the split is kept:** only for players where it predicts their held-out moves better than one style for the whole game.
   - **Recent games:** for players still active, a second fit gives their recent games more weight; it is kept only if it predicts their held-out moves (weighted the same way) better.
5. **Clock and situation:** small changes on top of the style, one for classical and one for fast games, then one for when they are behind and one for when ahead, by Maia-3's view of the position. Each pair is kept only if it predicts their held-out moves better.
6. **On the player network,** once it is made: each new or changed player's code (a few minutes each on the graphics chip), the network's view of their positions, and steps 4 and 5 again on top of it. A player plays on the network where that predicts their held-out moves better than plain Maia-3, which is normally everyone.
7. **Habits:** for classical and fast games apart, how often and how soon they agree draws, and how lost they were when they resigned. Play and Match use them for when the bot resigns and accepts or agrees draws.

**Authentic and Amplified:** the app plays the style as learned when set to Authentic (the default), and turns each player's trademarks (their clearest differences from the others) up three times when Amplified, so they show within one game. On the player network, Amplified adds the same push on top of their network style. The clock and situation changes are never turned up. The panel's likeness figures are for Authentic.

## Files

| Path | What it is |
|---|---|
| `server.py` | Serves the app and the panel's API; one job at a time |
| `gamebase.py` | Refreshes and reads the game base; also `python3 backend/gamebase.py refresh` or `stats` |
| `train.py` | Training; also `python3 backend/train.py`, `train.py all` (from scratch), `train.py network` (the player network, then training), or `train.py publish` |
| `sources.tsv` | Where each player's games come from: their PGN Mentor file, and their FIDE ID for Lichess |
| `requirements.txt` | The training packages, installed into `.venv` the first time you train |
| `requirements-net.txt` | PyTorch and ONNX for the player network, added to `.venv` the first time it is made |
| `data/games.sqlite` | The game base |
| `data/work/` | Training's intermediate files: about 40 MB per player, kept so later trainings only redo the slow part for players with new games |
| `data/work/net/` | The player network (`players.pt`), the players' codes (`codes.json`) and the style fits on top of it |
| `data/trained/` | The trained `styles.json`, `book-<player>.json`, `report.json`, and `players.onnx`, the player network for the app |

`data/` and `.venv/` stay on your Mac. They're not committed.

**FIDE IDs:** Lichess games are matched by FIDE ID, not by name. A name alone would also catch other players: there are several Anands and two Hou Yifans. The IDs in `sources.tsv` were checked against the database.

**Older Lichess months:** games from before about 2022 have no FIDE IDs. Vidit's and Nihal's early games, which PGN Mentor doesn't have, are matched by their names, the only name matches used.

## Using the trained styles in the app and the website

The server gives the trained styles to the app it serves, and the Mac app reads them from `data/trained` itself. The built-in files in `AI0/web` don't change.

To make the website, and a Mac app downloaded from a release, play the trained styles too, run:

```sh
python3 backend/train.py publish
```

This copies the trained styles and books, and the player network, into `AI0/web` and bumps the offline-cache version. Then rebuild the Mac app (`bash build-mac.sh`) or push to GitHub.
