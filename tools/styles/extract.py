# Step 1: one player's games -> the positions where they were to move, with Maia-3's move probabilities.
# Usage: python extract.py <key> <pgn file> <name regex> [max year] [--book-only]
# Writes data/<key>.pos.jsonl (sampled positions for learning the style: also each one's year, whether the game was fast
# chess, and Maia-3's expected score for the player), data/<key>.book.json (opening moves by position, counted
# separately for classical and fast games and weighted toward recent games for players still active), data/<key>.meta.json
# (games used, first-move stats, and their habits: how often and how soon they draw, and how lost they are when they
# resign). --book-only just rewrites the opening moves, which is quick.
# STYLE_DATA sets another folder for these files; STYLE_REUSE=1 keeps Maia-3's scores from the last run when the
# positions are the same (see below). A game with a [Me "White"] or [Me "Black"] tag (the player training
# backend adds one) is taken as theirs on that side, without matching the name pattern.
import datetime, hashlib, io, json, os, random, re, sys
from collections import Counter, defaultdict
import chess, chess.pgn, numpy as np, onnxruntime as ort

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, "..", "..", "AI0", "web")
OUT = os.environ.get("STYLE_DATA") or os.path.join(HERE, "data")
MAXPOS, BOOK_PLIES, ELO = 50000, 40, 2600
# Players with games in the last two years are still active: their recent games count more (half as much every HALF years).
HALF, ACTIVE = 6.0, datetime.date.today().year - 2
# The years a player is best known for (peaks.tsv): those games count fully, others half as much every ERA_HALF years
# away, and that replaces the recent-games weighting. A game without a date counts half.
ERA_HALF = 3.0
PEAKS = {}
for _line in open(os.path.join(HERE, "peaks.tsv"), encoding="utf-8"):
    _f = _line.rstrip("\n").split("\t")
    if _line.startswith("#") or len(_f) < 3: continue
    PEAKS[_f[0]] = (int(_f[1]), int(_f[2]))
# Fast chess (blitz, rapid, bullet): by the time control when a game has one, under an hour each; else played online, or an
# event named for it. Classical games have neither.
FAST_SITE = re.compile(r"chess\.com|chess24|lichess|playchess|internet|\bINT\b", re.I)
FAST_EVENT = re.compile(r"blitz|bullet|rapid|speed|banter|armageddon|titled|online|pro league|\binv\b|invitational|tour final|"
                        r"meltwater|champions chess tour|\bcct\b|chessable|ftx|crypto cup|clutch|showdown|katara|tie-?break|playoff|"
                        r"knockout combined|\bsig\b|blind", re.I)

def is_fast(h):
    m = re.match(r"\s*(?:\d+/)?(\d+)", h.get("TimeControl", ""))
    if m:
        v = int(m.group(1)); return (v * 60 if v < 100 else v) < 3600   # under 100: minutes, else seconds
    return bool(FAST_SITE.search(h.get("Site", "")) or FAST_EVENT.search(h.get("Event", "")))

def theirs(h, rx):
    """The side the player had in this game, or None."""
    if h.get("Me") in ("White", "Black"): return chess.WHITE if h["Me"] == "White" else chess.BLACK
    w, b = h.get("White", ""), h.get("Black", "")
    return chess.WHITE if rx.search(w) and not rx.search(b) else chess.BLACK if rx.search(b) and not rx.search(w) else None

def year_of(h):
    y = h.get("Date", "????")[:4]
    return int(y) if y.isdigit() else None

def score(wdl):
    """Maia-3's expected score for the side to move, from its loss/draw/win logits."""
    e = np.exp(wdl - wdl.max()); e /= e.sum(); return float(e[2] + e[1] / 2)
CH = "PNBRQKpnbrqk"
MOVES = {m: i for i, m in enumerate(json.load(open(f"{WEB}/moves.json")))}

def tokens(fen):  # same as engine.js
    place, turn = fen.split(" ")[:2]; t = np.zeros(768, np.float32)
    for r, row in enumerate(place.split("/")):
        f = 0
        for c in row:
            if c.isdigit(): f += int(c); continue
            ch, rank = CH.index(c), 7 - r
            if turn == "b": ch = (ch + 6) % 12; rank = 7 - rank
            t[(rank * 8 + f) * 12 + ch] = 1; f += 1
    return t

def mirror(u): return u[0] + str(9 - int(u[1])) + u[2] + str(9 - int(u[3])) + u[4:]

def encode(fens):
    boards = [tokens(f) for f in fens[-8:]]
    while len(boards) < 8: boards.insert(0, boards[0])
    b = np.stack(boards).reshape(8, 64, 12)            # history, square, piece
    return b.transpose(1, 0, 2).reshape(64, 96)       # square, history*12 + piece

def main(key, path, pattern, max_year=None, book_only=False):
    rx = re.compile(pattern, re.I); rng = random.Random(key)
    # First their newest game, so recent games can count more.
    latest = 0
    with open(path, encoding="latin-1") as fh:
        while (h := chess.pgn.read_headers(fh)) is not None:
            if theirs(h, rx) is not None and (y := year_of(h)) and (not max_year or y <= max_year): latest = max(latest, y)
    active, era = latest >= ACTIVE, PEAKS.get(key)
    if era:
        lo, hi = era
        weight = lambda y: (1.0 if lo <= y <= hi else 0.5 ** ((lo - y if y < lo else y - hi) / ERA_HALF)) if y else 0.5
    else:
        weight = lambda y: 0.5 ** ((latest - y) / HALF) if active and y else 1.0
    seen, used, skipped = set(), 0, Counter()
    first_w, reply_e4 = Counter(), Counter()
    book = defaultdict(lambda: defaultdict(lambda: [0, 0, 0.0, 0.0]))   # position -> move -> classical games, fast games, and the same weighted
    games = {"slow": [], "fast": []}        # per game: their score (1, 0.5, 0), plies, and for a resigned loss, its final position
    sample, n_pos = [], 0
    with open(path, encoding="latin-1") as fh:
        while True:
            try: g = chess.pgn.read_game(fh)
            except Exception: skipped["unreadable"] += 1; continue
            if g is None: break
            h = g.headers
            if "FEN" in h or h.get("Variant", "Standard") != "Standard" or g.errors: skipped["setup or errors"] += 1; continue
            year = year_of(h)
            if max_year and year and year > max_year: skipped["too late"] += 1; continue
            w, b = h.get("White", ""), h.get("Black", "")
            me = theirs(h, rx)
            if me is None: skipped["player not found"] += 1; continue
            moves = list(g.mainline_moves())
            if len(moves) < 10: skipped["under 10 plies"] += 1; continue
            sig = hashlib.md5((w + b + h.get("Date", "") + " ".join(m.uci() for m in moves)).encode()).hexdigest()
            if sig in seen: skipped["duplicate"] += 1; continue
            seen.add(sig); used += 1
            fast, wt = is_fast(h), weight(year)
            board = chess.Board(); fens = [board.fen()]; last = ""
            fw = wt if era else 1     # first moves: weighted by their best years, if they have them
            if me == chess.WHITE: first_w[moves[0].uci()] += fw
            elif moves[0].uci() == "e2e4": reply_e4[moves[1].uci()] += fw
            for ply, mv in enumerate(moves):
                if board.turn == me:
                    if ply < BOOK_PLIES:
                        c = book[" ".join(board.fen().split(" ")[:3])][mv.uci()[:4]]
                        c[fast] += 1; c[2 + fast] += wt
                    legal = [] if book_only else [m.uci() for m in board.legal_moves]
                    if len(legal) > 1:
                        n_pos += 1
                        item = (fens[-8:], last, legal, legal.index(mv.uci()), ply, year, int(fast))
                        if len(sample) < MAXPOS: sample.append(item)
                        elif (j := rng.randrange(n_pos)) < MAXPOS: sample[j] = item
                board.push(mv); fens.append(board.fen()); last = mv.uci()
            res = h.get("Result", "*")
            if res in ("1-0", "0-1", "1/2-1/2"):
                mine = 0.5 if res == "1/2-1/2" else float((res == "1-0") == (me == chess.WHITE))
                # A loss that didn't end in mate: they resigned (or lost on time), in this position.
                end = fens[-8:] if mine == 0 and not board.is_checkmate() else None
                games["fast" if fast else "slow"].append((mine, len(moves), end, board.turn == me, wt))
    json.dump({"latest": latest, "active": active, "half": HALF, "era": era, "era_half": ERA_HALF,
               "moves": {k: {u: [c[0], c[1], round(c[2], 3), round(c[3], 3)] for u, c in v.items()} for k, v in book.items()}},
              open(f"{OUT}/{key}.book.json", "w"))
    if book_only: print(f"{key}: {used} games, book {len(book)} positions", flush=True); return
    # Maia-3 at 2600 for the sampled positions, in batches.
    o = ort.SessionOptions(); o.intra_op_num_threads = 1
    sess = ort.InferenceSession(f"{WEB}/maia3-5m.onnx", o, providers=["CPUExecutionProvider"])
    packed = []     # each position as the network sees it, for the player network (net.py): <key>.tok.npz
    def maia(hists, sampled=False):     # sampled: the sampled positions (kept for tok.npz, and maybe scored last time)
        x = np.stack([encode(f) for f in hists]); e = np.full(len(hists), ELO, np.int64)
        if sampled: packed.append(np.packbits(x.astype(np.uint8).reshape(len(hists), -1), axis=1))
        return None if sampled and old else sess.run(["logits_move", "logits_value"], {"tokens": x, "self_elo": e, "oppo_elo": e})
    # STYLE_REUSE=1: when the positions are exactly the ones scored last time, keep Maia-3's scores from then (for when
    # only the books, weights or habits changed: the scoring is the slow part).
    path, old = f"{OUT}/{key}.pos.jsonl", None
    if os.environ.get("STYLE_REUSE") == "1" and os.path.exists(path):
        old = [json.loads(line) for line in open(path)]
        if len(old) != len(sample) or any(o["fen"] != p[0][-1] or o["legal"] != p[2] or o["y"] != p[3] for o, p in zip(old, sample)): old = None
    with open(path + ".part", "w") as out:
        for s in range(0, len(sample), 256):
            part = sample[s:s + 256]
            res = maia([p[0] for p in part], sampled=True)
            for i, (fh8, last, legal, y, ply, year, fast) in enumerate(part):
                if old: logp, v = old[s + i]["logp"], old[s + i]["v"]
                else:
                    l, black = res[0][i], fh8[-1].split(" ")[1] == "b"
                    z = np.array([l[MOVES[mirror(u) if black else u]] for u in legal], np.float64)
                    logp = z - z.max(); logp -= np.log(np.exp(logp).sum())
                    logp, v = [round(x, 5) for x in logp.tolist()], round(score(res[1][i]), 3)
                out.write(json.dumps({"fen": fh8[-1], "last": last, "legal": legal, "logp": logp, "y": y, "ply": ply,
                                      "yr": year, "fast": fast, "v": v}) + "\n")
    os.replace(path + ".part", path)
    if old: print(f"{key}: same positions as last time, so Maia-3's scores from then were kept", flush=True)
    np.savez_compressed(f"{OUT}/{key}.tok.npz", tokens=np.concatenate(packed) if packed else np.zeros((0, 768), np.uint8))
    # Their habits, separately for classical and fast games: how often and how soon they draw, how long they fight on
    # in lost games, and Maia-3's expected score for them in the final position of a game they resigned.
    habits = {}
    for kind, gs in games.items():
        # A player with best years: their habits from the games near them (at least half weight), if there are 30.
        if era and sum(g[4] >= 0.5 for g in gs) >= 30: gs = [g for g in gs if g[4] >= 0.5]
        if len(gs) < 30: continue
        ends = [g for g in gs if g[2] is not None]
        mine = []
        for s in range(0, len(ends), 256):
            part = ends[s:s + 256]
            for g, v in zip(part, maia([g[2] for g in part])[1]):
                v = score(v); mine.append(v if g[3] else 1 - v)    # theirs, whoever was to move
        draws = sorted(g[1] for g in gs if g[0] == 0.5); losses = sorted(g[1] for g in gs if g[0] == 0)
        q = lambda xs, f: xs[min(len(xs) - 1, int(f * len(xs)))] if xs else None
        habits[kind] = {"games": len(gs), "draw_rate": round(len(draws) / len(gs), 3),
                        "short_draws": round(sum(d <= 60 for d in draws) / len(gs), 3),
                        "draw_plies": [q(draws, .2), q(draws, .5)], "loss_plies": q(losses, .5),
                        "resign_score": [round(q(sorted(mine), .5), 3), round(q(sorted(mine), .8), 3)] if len(mine) >= 10 else None}
    n_fast = sum(len(gs) for k, gs in games.items() if k == "fast"); n_all = sum(len(gs) for gs in games.values())
    json.dump({"games": used, "positions": n_pos, "sampled": len(sample), "skipped": skipped, "first_w": {u: round(c, 3) for u, c in first_w.items()},
               "reply_e4": {u: round(c, 3) for u, c in reply_e4.items()}, "latest": latest, "active": active, "era": era, "era_half": ERA_HALF, "fast_share": round(n_fast / max(n_all, 1), 3), "habits": habits},
              open(f"{OUT}/{key}.meta.json", "w"))
    print(f"{key}: {used} games ({round(100 * n_fast / max(n_all, 1))}% fast, newest {latest}), {n_pos} positions, sampled {len(sample)}, skipped {dict(skipped)}", flush=True)

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    args = [a for a in sys.argv[1:] if a != "--book-only"]
    main(args[0], args[1], args[2], int(args[3]) if len(args) > 3 else None, "--book-only" in sys.argv)
