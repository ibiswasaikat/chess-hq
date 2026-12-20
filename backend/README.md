# Player training

This folder adds a backend that runs on your Mac. It keeps a **game base**, every famous player's real games in one file, up to date. It also **trains** the players' bots from those games so they play more like the real players. You use both from the **Player training** panel on the app's home page.

## Start it

In Terminal, from the `chess-hq` folder:

```sh
python3 backend/server.py --open
```

That opens http://127.0.0.1:8765, which is the whole app plus the live panel. Press Ctrl-C in Terminal to stop the server.

The server needs Python 3.14 or later. That's the version from python.org, already on this Mac.

**Where the panel works:** the GitHub Pages site and the Mac app can't reach a backend, so their panel only explains how to start it.

## The panel

- **Refresh games** fetches what's new from two sources:
  - Each player's file on [PGN Mentor](https://www.pgnmentor.com/files.html#players), downloaded again only when it has changed.
  - The [Lichess broadcast database](https://database.lichess.org/#broadcasts) (CC0), one file per month of top tournaments. Each month is read once.

  The first refresh takes the longest: it reads every month since January 2021, about 70 files of 3 to 25 MB. Later refreshes only download what changed.

  A download that stalls is retried over a fresh connection and carries on where it stopped. A source that still can't be read is skipped, the panel names it, and the next refresh tries it again.
- **Train players** rebuilds every player's style and opening book from the game base. The first run takes about 20 minutes; later runs redo the slow part only for players with new games.
- **Each player** shows, for every player:
  - how many games they have, and how many are new since the last training;
  - **how like them the bot is.**

  **How likeness is measured:** a tenth of each player's positions are held out of training. The panel shows how often the trained bot's first choice in those positions is the move the player really made, next to Maia-3 alone at 2600.
- **While either runs,** the Mac doesn't go to sleep by itself. Closing the lid still sleeps it, and that pauses the job.
- **New styles ready: reload to play them** appears after training. The page reads the styles once, so the bots switch to the new styles when you reload.

## What training does

The steps are the ones in [`tools/styles`](../tools/styles), run on the game base:

1. **Maia-3's view** of up to 50,000 of each player's positions, at 2600.
2. **Move descriptions:** every legal move in those positions, described by the app's own `style.js` with 46 traits (sacrifices, trades, pawn storms and so on). This runs in `jsc`, the JavaScript engine built into macOS, so nothing else needs installing, and learning and playing use the same code.
3. **Opening book:** the positions they reached at least twice in the first 30 plies, and the moves they chose there.
4. **Style:** the trait weights that best predict the moves they really played. The trainer fits them for the whole game, then separately for the opening (to move 15), the middlegame and the endgame (26 points of pieces or fewer).
   - **When the split is kept:** only for players where it predicts their held-out moves better than one style for the whole game.
   - **What gets exaggerated:** in play, the app exaggerates each player's difference from the others (three times) so it shows within one game. The panel's likeness figure is for the learned style itself, before that.

## Files

| Path | What it is |
|---|---|
| `server.py` | Serves the app and the panel's API; one job at a time |
| `gamebase.py` | Refreshes and reads the game base; also `python3 backend/gamebase.py refresh` or `stats` |
| `train.py` | Training; also `python3 backend/train.py`, `train.py all` (from scratch), or `train.py publish` |
| `sources.tsv` | Where each player's games come from: their PGN Mentor file, and their FIDE ID for Lichess |
| `requirements.txt` | The training packages, installed into `.venv` the first time you train |
| `data/games.sqlite` | The game base |
| `data/work/` | Training's intermediate files: about 40 MB per player, kept so later trainings only redo the slow part for players with new games |
| `data/trained/` | The trained `styles.json`, `book-<player>.json` and `report.json` |

`data/` and `.venv/` stay on your Mac. They're not committed.

**FIDE IDs:** Lichess games are matched by FIDE ID, not by name. A name alone would also catch other players: there are several Anands and two Hou Yifans. The IDs in `sources.tsv` were checked against the database.

**Older Lichess months:** games from before about 2022 have no FIDE IDs. Vidit's early games, which PGN Mentor doesn't have, are matched by his name, the only name match used.

## Using the trained styles in the app and the website

The server gives the trained styles to the app it serves. The built-in files in `HumanChess/web` don't change.

To make the Mac app and the website play the trained styles too, run:

```sh
python3 backend/train.py publish
```

This copies the trained styles and books into `HumanChess/web` and bumps the offline-cache version. Then rebuild the Mac app (`bash build-mac.sh`) or push to GitHub.
