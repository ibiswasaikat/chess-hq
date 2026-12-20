# Step 1: one player's games -> the positions where they were to move, with Maia-3's move probabilities.
# Usage: python extract.py <key> <pgn file> <name regex> [max year] [--book-only]
# Writes data/<key>.pos.jsonl (sampled positions for learning the style), data/<key>.book.json (opening moves by position),
# data/<key>.meta.json (games used, first-move stats). --book-only just rewrites the opening moves, which is quick.
# STYLE_DATA sets another folder for these files. A game with a [Me "White"] or [Me "Black"] tag (the player training
# backend adds one) is taken as theirs on that side, without matching the name pattern.
import hashlib, io, json, os, random, re, sys
from collections import Counter, defaultdict
import chess, chess.pgn, numpy as np, onnxruntime as ort

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, "..", "..", "HumanChess", "web")
OUT = os.environ.get("STYLE_DATA") or os.path.join(HERE, "data")
MAXPOS, BOOK_PLIES, ELO = 50000, 30, 2600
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
    seen, used, skipped = set(), 0, Counter()
    first_w, reply_e4 = Counter(), Counter()
    book = defaultdict(Counter)
    sample, n_pos = [], 0
    with open(path, encoding="latin-1") as fh:
        while True:
            try: g = chess.pgn.read_game(fh)
            except Exception: skipped["unreadable"] += 1; continue
            if g is None: break
            h = g.headers
            if "FEN" in h or h.get("Variant", "Standard") != "Standard" or g.errors: skipped["setup or errors"] += 1; continue
            year = (h.get("Date", "????")[:4])
            if max_year and year.isdigit() and int(year) > max_year: skipped["too late"] += 1; continue
            w, b = h.get("White", ""), h.get("Black", "")
            me = chess.WHITE if rx.search(w) and not rx.search(b) else chess.BLACK if rx.search(b) and not rx.search(w) else None
            if h.get("Me") in ("White", "Black"): me = chess.WHITE if h["Me"] == "White" else chess.BLACK
            if me is None: skipped["player not found"] += 1; continue
            moves = list(g.mainline_moves())
            if len(moves) < 10: skipped["under 10 plies"] += 1; continue
            sig = hashlib.md5((w + b + h.get("Date", "") + " ".join(m.uci() for m in moves)).encode()).hexdigest()
            if sig in seen: skipped["duplicate"] += 1; continue
            seen.add(sig); used += 1
            board = chess.Board(); fens = [board.fen()]; last = ""
            if me == chess.WHITE: first_w[moves[0].uci()] += 1
            elif moves[0].uci() == "e2e4": reply_e4[moves[1].uci()] += 1
            for ply, mv in enumerate(moves):
                if board.turn == me:
                    if ply < BOOK_PLIES: book[" ".join(board.fen().split(" ")[:3])][mv.uci()[:4]] += 1
                    legal = [] if book_only else [m.uci() for m in board.legal_moves]
                    if len(legal) > 1:
                        n_pos += 1
                        item = (fens[-8:], last, legal, legal.index(mv.uci()), ply)
                        if len(sample) < MAXPOS: sample.append(item)
                        elif (j := rng.randrange(n_pos)) < MAXPOS: sample[j] = item
                board.push(mv); fens.append(board.fen()); last = mv.uci()
    json.dump({k: dict(v) for k, v in book.items()}, open(f"{OUT}/{key}.book.json", "w"))
    if book_only: print(f"{key}: {used} games, book {len(book)} positions", flush=True); return
    # Maia-3 at 2600 for the sampled positions, in batches.
    o = ort.SessionOptions(); o.intra_op_num_threads = 1
    sess = ort.InferenceSession(f"{WEB}/maia3-5m.onnx", o, providers=["CPUExecutionProvider"])
    with open(f"{OUT}/{key}.pos.jsonl", "w") as out:
        for s in range(0, len(sample), 256):
            part = sample[s:s + 256]
            x = np.stack([encode(p[0]) for p in part]); e = np.full(len(part), ELO, np.int64)
            lm = sess.run(["logits_move"], {"tokens": x, "self_elo": e, "oppo_elo": e})[0]
            for (fh8, last, legal, y, ply), l in zip(part, lm):
                black = fh8[-1].split(" ")[1] == "b"
                z = np.array([l[MOVES[mirror(u) if black else u]] for u in legal], np.float64)
                logp = z - z.max(); logp -= np.log(np.exp(logp).sum())
                out.write(json.dumps({"fen": fh8[-1], "last": last, "legal": legal, "logp": [round(v, 5) for v in logp.tolist()], "y": y, "ply": ply}) + "\n")
    json.dump({"games": used, "positions": n_pos, "sampled": len(sample), "skipped": skipped, "first_w": first_w, "reply_e4": reply_e4}, open(f"{OUT}/{key}.meta.json", "w"))
    print(f"{key}: {used} games, {n_pos} positions, sampled {len(sample)}, skipped {dict(skipped)}", flush=True)

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    args = [a for a in sys.argv[1:] if a != "--book-only"]
    main(args[0], args[1], args[2], int(args[3]) if len(args) > 3 else None, "--book-only" in sys.argv)
