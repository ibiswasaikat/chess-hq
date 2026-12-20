# Building the famous players' styles

These scripts make `HumanChess/web/styles.json` (what all the players share, each player's own style, and facts about them) and the opening books `HumanChess/web/book-<key>.json` from the players' real games. The app itself never runs them.

The easier way to run them is the player training backend in [`backend/`](../../backend): it keeps the games up to date for you and runs these same steps from a button on the app's home page. This page is for running them by hand.

## What you need

- Python 3 with `pip install chess onnxruntime numpy scipy` (and `zstandard` for Lichess games)
- A JavaScript engine for the `.mjs` steps: `jsc`, which is built into macOS, or Node 22.12 or later (set `NODE` to its path)
- The games, as PGN files in `pgn/` (this folder is not committed):
  - Most players come from [PGN Mentor](https://www.pgnmentor.com/files.html#players). Download each player's zip (for example `Carlsen.zip`) and unzip it into `pgn/`.
  - Vidit comes from the [Lichess broadcast database](https://database.lichess.org/#broadcasts): `bash fetch_lichess.sh 2021-01 2026-11 'Gujr?a?thi' 5029465 pgn/Vidit.pgn`

`players.tsv` lists each player's key, games file, the pattern that finds them in the White and Black headers, and the short label the app shows. A new player also needs an entry in `HumanChess/web/players.js`.

## Run

```
PY=path/to/python JOBS=4 bash run.sh
```

It takes about an hour for all 24 players. The steps:

1. `extract.py` reads each game and keeps the positions where the player was to move: up to 50,000 per player, sampled the same way every time. For each one it records Maia-3's move probabilities at 2600, using the model in `HumanChess/web`. It also counts their moves in the first 30 plies for the book. With `--book-only` it just recounts those, which takes a few minutes.
2. `features.mjs` describes every legal move in those positions with the app's own `style.js` (46 traits), so learning and playing always agree.
3. `book.mjs` writes the opening book: their 5,000 most-reached positions in the first 30 plies, with the moves they chose at least 4% of the time.
4. `fit.py` learns weights on the traits that best predict the moves they actually chose, in two passes. `one` fits each player alone, pulled gently toward plain Maia. `base` averages those into what all the players share. `two` fits each player again, pulled toward that average instead, so the difference is their own style. Players with fewer games are pulled harder, so their noise is not exaggerated. Every 10th position is held out of both passes: `two` prints how well plain Maia, the shared average, their own style and the exaggerated style predict those positions (log likelihood per position, and how often the top choice was their move).
5. `fit.py three` fits each player again separately for the opening (to move 15), the middlegame and the endgame (26 points of pieces or fewer, as `phase()` in `style.js` decides), starting from their one style. A phase with fewer than 200 of their positions keeps the one style. The split is kept only if it predicts their held-out positions better. `basep` averages the phase styles into a shared style per phase, and `held` measures the style as the app plays it.
6. `config.mjs` and `fit.py combine` write `styles.json`. For players whose split was kept it also has `dp` (their own part per phase) and `_.bp` (the shared part per phase); the app uses these when present. The app plays the shared part plus three times each player's own part (`AMP` in `fit.py`), so the style shows in one game. The facts are their favourite first moves, plus up to two traits where they clearly differ from the all-player average after the opening. `sharp` says how much more often than the others they offered material and stormed the king (+), or traded and played quietly (-). When Stockfish checks a sharp player's choices, the app gives their risky moves more room.

`combine` also writes `data/report.json`: for each player, how often plain Maia, the shared style, their own style and the style by phase guess their held-out moves.

Two settings move the files: `STYLE_DATA` is where the working files go (default `data/`), and `STYLE_OUT` is where `styles.json` and the books go (default `HumanChess/web`). The backend points them at `backend/data/`.

Then change `VERSION` in `HumanChess/web/sw.js`, and add any new book file to its `FILES` list.
