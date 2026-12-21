# Player cards: an overall rating (OVR) and eight attributes, 0 to 99, for every player, like a football game's player cards.
# Usage: python attributes.py [--again] [key ...]
#
# What each attribute measures, from the player's own games (the same games, peak years and Maia-3 as the style training):
#   ATT Attack     how often their moves go for the king: pressure around it, pawn storms, checks, offered material
#   DEF Defence    how they score from worse positions (Maia-3 has them at 35% or less), beyond how they score overall,
#                  and how lost they are when they finally resign
#   VIS Vision     how often they make threats, offer pieces and give up the exchange
#   INT Intuition  how often they play the move a strong player's instinct picks first (Maia-3's top choice), and how
#                  much better they do in fast chess than in slow, where there is no time to calculate
#   STR Strategy   quiet moves and knights on outposts: slow, positional play
#   END Endgame    how they score from the first endgame position of a game (6 pieces or fewer besides kings and pawns)
#                  and from better positions (65% or more), beyond how they score overall
#   OPN Opening    how good their position is when the opening is over (move 13), by Maia-3's expected score
#   FGT Fight      how rarely they draw, and especially how rarely they agree a short draw
# Each measure is compared with what is usual for the player's time (a smooth curve through the players' peak years),
# since chess in Morphy's or Tal's day was sharper all round and Maia-3 learned from today's games. Measures from results
# count for less when there are few games.
# The measured profile is blended with the player's reputation (REPUTE below, what they are famous for, and their
# playstyle), centred on their OVR, and spread so one standard deviation is 5 points.
#   OVR is their peak rating (players.js) on a 99 scale, with ratings from before 2000 raised for rating inflation (up to
#   100 points for peaks before 1950).
# Writes ../../AI0/web/attributes.json. The game measurements are kept per player in backend/data/work/<key>.attr.json,
# so a second run only redoes the blend (--again measures again).
import json, math, os, random, re, sys
from multiprocessing import Pool
import chess, chess.pgn, numpy as np, onnxruntime as ort
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from extract import is_fast, theirs, year_of, encode, score, PEAKS, ERA_HALF, HALF, ACTIVE, WEB, ELO

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
WORK = os.path.join(ROOT, "backend", "data", "work")
OUT = os.path.join(ROOT, "AI0", "web", "attributes.json")
NAMES = ["ATT", "DEF", "VIS", "INT", "STR", "END", "OPN", "FGT"]
LONG = ["Attack", "Defence", "Vision", "Intuition", "Strategy", "Endgame", "Opening", "Fight"]
MAXG, FIRST, STEP = 1500, 24, 8          # games per player; their first checkpoint at move 13, then every 4 moves
WORSE, BETTER, ENDGAME = 0.35, 0.65, 6

# Reputation: what each player is famous for, in standard deviations (+ 1.2, ++ 2, - -1), on top of their playstyle's.
GROUP = {
    "romantic": {"ATT": 1, "VIS": 1, "FGT": .5, "DEF": -.5, "END": -.5},
    "dynamo": {"ATT": .5, "OPN": 1, "FGT": .5},
    "maverick": {"VIS": 1, "INT": .5, "FGT": .5, "OPN": -.5},
    "classicist": {"STR": .5, "OPN": .5, "END": .5},
    "ambusher": {"DEF": 1, "FGT": .5, "INT": .5},
    "technician": {"END": 1, "STR": .5, "INT": .5, "ATT": -.5},
    "constrictor": {"STR": 1, "DEF": .5, "ATT": -.5},
    "stoic": {"DEF": 1, "OPN": .5, "FGT": -1, "ATT": -.5},
}
REPUTE = {
    "magnus": "+END +INT +FGT", "vishy": "++INT +OPN +VIS", "tal": "++ATT ++VIS -DEF", "kasparov": "++OPN +ATT +VIS",
    "fischer": "+OPN +END +FGT", "karpov": "++STR +DEF +END +INT", "petrosian": "++DEF +STR -FGT", "capablanca": "++END +INT -OPN",
    "morphy": "+ATT +VIS +INT", "nakamura": "++INT +FGT +DEF", "polgar": "+ATT +VIS", "alekhine": "+ATT +VIS +OPN",
    "kramnik": "++OPN +STR -FGT", "aronian": "+VIS +INT", "caruana": "++OPN +STR", "ding": "+DEF +STR +INT",
    "nepo": "+INT +OPN", "hou": "+STR +END", "vidit": "+STR +DEF", "firouzja": "+ATT +INT +FGT", "arjun": "+FGT +ATT +INT",
    "pragg": "+OPN +INT", "gukesh": "+VIS +FGT +STR", "sindarov": "+ATT +FGT", "so": "+DEF +STR -FGT", "giri": "++OPN +DEF -FGT",
    "mvl": "+OPN +INT +DEF", "mamedyarov": "+ATT +VIS +INT", "grischuk": "+VIS +INT", "nodirbek": "+ATT +INT",
    "keymer": "+STR +VIS", "weiyi": "++ATT +VIS", "nihal": "+INT +END", "topalov": "+ATT ++FGT +OPN", "ivanchuk": "++VIS +OPN +INT",
    "shirov": "+ATT ++VIS", "karjakin": "++DEF +INT", "steinitz": "+DEF ++STR", "lasker": "+DEF +FGT +INT", "euwe": "+OPN +STR",
    "botvinnik": "+OPN +STR", "smyslov": "++END +INT", "spassky": "+INT +ATT", "korchnoi": "+DEF ++FGT", "keres": "+ATT +OPN",
    "bronstein": "++VIS +INT", "rubinstein": "++END +STR", "duda": "+INT +FGT", "rapport": "+VIS +INT", "humpy": "+END +DEF +STR",
    "anderssen": "++ATT ++VIS -DEF", "marshall": "+ATT +OPN +FGT", "dubov": "+VIS +OPN +INT", "larsen": "+FGT +VIS -OPN",
    "tarrasch": "++STR +OPN", "svidler": "+OPN +INT", "kamsky": "+DEF +FGT +END", "radjabov": "+OPN +DEF -FGT", "adams": "+STR +END +INT",
    "harikrishna": "+STR +END", "nimzowitsch": "++STR +DEF +VIS", "gelfand": "+STR +OPN +END", "leko": "++DEF +OPN -FGT",
    "schlechter": "++DEF +END -FGT",
}

def players():
    """key -> (name pattern, games file) from players.tsv, and key -> (group, elo) from players.js."""
    pat = {}
    for line in open(os.path.join(HERE, "players.tsv"), encoding="utf-8"):
        f = line.rstrip("\n").split("\t")
        if line.startswith("#") or len(f) < 3: continue
        pat[f[0]] = f[2]
    js = open(os.path.join(ROOT, "AI0", "web", "players.js"), encoding="utf-8").read()
    info = {}
    for m in re.finditer(r"\n  (\w+): \{(.*?)\n  \}", js, re.S):
        g, e = re.search(r"group: '(\w+)'", m.group(2)), re.search(r"elo: (\d+)", m.group(2))
        if g and e: info[m.group(1)] = (g.group(1), int(e.group(1)))
    return pat, info

def weigher(key, latest):
    era = PEAKS.get(key)
    if era:
        lo, hi = era
        return lambda y: (1.0 if lo <= y <= hi else 0.5 ** ((lo - y if y < lo else y - hi) / ERA_HALF)) if y else 0.5
    return lambda y: 0.5 ** ((latest - y) / HALF) if latest >= ACTIVE and y else 1.0

def pieces(board):
    return sum(len(board.pieces(t, c)) for t in (chess.KNIGHT, chess.BISHOP, chess.ROOK, chess.QUEEN) for c in (chess.WHITE, chess.BLACK))

def measure(args):
    """One player's games -> what their results say (see the top of this file), into <key>.attr.json."""
    key, pattern = args
    rx, rng, path = re.compile(pattern, re.I), random.Random(key), os.path.join(WORK, "pgn", f"{key}.pgn")
    heads = []          # (offset, side, year, fast, score)
    with open(path, encoding="latin-1") as fh:
        while True:
            off = fh.tell(); h = chess.pgn.read_headers(fh)
            if h is None: break
            me, res = theirs(h, rx), h.get("Result", "*")
            if me is None or res not in ("1-0", "0-1", "1/2-1/2") or "FEN" in h or h.get("Variant", "Standard") != "Standard": continue
            heads.append((off, me, year_of(h), is_fast(h), 0.5 if res == "1/2-1/2" else float((res == "1-0") == (me == chess.WHITE))))
    latest = max((y for _, _, y, _, _ in heads if y), default=0); wt = weigher(key, latest)
    # Up to MAXG games, chosen with their weight (games from their best years more likely), without repeats.
    keyed = sorted(heads, key=lambda g: -rng.random() ** (1 / max(wt(g[2]), 1e-3)))[:MAXG]
    o = ort.SessionOptions(); o.intra_op_num_threads = 1
    sess = ort.InferenceSession(f"{WEB}/maia3-5m.onnx", o, providers=["CPUExecutionProvider"])
    games, hists = [], []
    with open(path, encoding="latin-1") as fh:
        for off, me, year, fast, sc in sorted(keyed):
            fh.seek(off)
            try: g = chess.pgn.read_game(fh)
            except Exception: continue
            if g is None or g.errors: continue
            board, fens, cps = chess.Board(), [chess.Board().fen()], []
            moves = list(g.mainline_moves())
            if len(moves) < FIRST + 2: continue
            for ply, mv in enumerate(moves):
                if board.turn == me and ply >= FIRST and (ply - FIRST) % STEP < 2:
                    cps.append((ply, len(hists), pieces(board) <= ENDGAME)); hists.append(fens[-8:])
                board.push(mv); fens.append(board.fen())
            games.append({"w": wt(year), "fast": fast, "s": sc, "white": me == chess.WHITE, "cps": cps})
    v = []
    for s in range(0, len(hists), 256):
        x = np.stack([encode(f) for f in hists[s:s + 256]]); e = np.full(len(x), ELO, np.int64)
        v += [score(r) for r in sess.run(["logits_value"], {"tokens": x, "self_elo": e, "oppo_elo": e})[0]]
    acc = {k: [0.0, 0.0, 0] for k in ("all", "slow", "fast", "worse", "better", "end", "open_w", "open_b")}
    def add(k, x, w): a = acc[k]; a[0] += w * x; a[1] += w; a[2] += 1
    for g in games:
        if not g["cps"]: continue
        w, s, cps = g["w"], g["s"], [(ply, v[i], end) for ply, i, end in g["cps"]]
        add("open_w" if g["white"] else "open_b", cps[0][1], w)
        for _, x, _ in cps:
            add("all", s - x, w / len(cps)); add("fast" if g["fast"] else "slow", s - x, w / len(cps))
        for k, hit in (("worse", lambda c: c[1] <= WORSE), ("better", lambda c: c[1] >= BETTER), ("end", lambda c: c[2])):
            c = next((c for c in cps if hit(c)), None)
            if c: add(k, s - c[1], w)
    out = {k: {"mean": round(a[0] / a[1], 4) if a[1] else None, "n": a[2]} for k, a in acc.items()}
    out["games"], out["latest"], out["positions"] = len(games), latest, len(hists)
    json.dump(out, open(os.path.join(WORK, f"{key}.attr.json"), "w"))
    print(f"{key}: {len(games)} games, {len(hists)} positions", flush=True)
    return key

def z(vals, year=None):
    """Standard scores across the players. With year (each player's peak), compared with what is usual for their time:
    what is left after a smooth curve through the years (chess in Morphy's or Tal's day was sharper all round, and Maia-3
    learned from today's games)."""
    ks = [k for k in vals if vals[k] is not None]
    if len(ks) < 5: return {}
    y = np.array([vals[k] for k in ks], float)
    if year:
        t = np.array([year[k] for k in ks], float); t = (t - t.mean()) / (t.std() or 1)
        X = np.stack([np.ones_like(t), t, t * t], 1); y = y - X @ np.linalg.lstsq(X, y, rcond=None)[0]
    sd = y.std() or 1
    return {k: float(v / sd) for k, v in zip(ks, y - y.mean())}

def blend(keys, info):
    T = json.load(open(os.path.join(WORK, "build.json")))["traits"]
    rate = {k: json.load(open(os.path.join(WORK, f"{k}.fit.json")))["rates"] for k in keys}
    meta = {k: json.load(open(os.path.join(WORK, f"{k}.meta.json"))) for k in keys}
    att = {k: json.load(open(os.path.join(WORK, f"{k}.attr.json"))) for k in keys}
    end_year = {k: PEAKS[k][1] if k in PEAKS else meta[k]["latest"] for k in keys}
    era = {k: (PEAKS[k][0] + PEAKS[k][1]) / 2 if k in PEAKS else meta[k]["latest"] - 4 for k in keys}   # the middle of their peak
    R = lambda t: {k: rate[k][T.index(t)] for k in keys}
    M = lambda k, f: att[k][f]["mean"]
    def shrink(zs, f, n0=150): return {k: v * att[k][f]["n"] / (att[k][f]["n"] + n0) for k, v in zs.items()}
    def mean_z(*parts):
        out = {}
        for k in keys:
            got = [(w * p[k]) for w, p in parts if k in p]; ws = [w for w, p in parts if k in p]
            out[k] = sum(got) / sum(ws) if ws else 0.0
        return out
    habit = lambda k, f: (meta[k]["habits"].get("slow") or meta[k]["habits"].get("fast") or {}).get(f)
    rs = lambda k: (habit(k, "resign_score") or [None])[0]
    # Out of the opening: their expected score there, against the average for that colour.
    base_w = sum(M(k, "open_w") for k in keys) / len(keys); base_b = sum(M(k, "open_b") for k in keys) / len(keys)
    opening = {k: ((M(k, "open_w") - base_w) * att[k]["open_w"]["n"] + (M(k, "open_b") - base_b) * att[k]["open_b"]["n"])
               / (att[k]["open_w"]["n"] + att[k]["open_b"]["n"]) for k in keys}
    beyond = lambda f: {k: M(k, f) - M(k, "all") if M(k, f) is not None else None for k in keys}
    speed = {k: M(k, "fast") - M(k, "slow") if att[k]["fast"]["n"] >= 300 and att[k]["slow"]["n"] >= 300 else None for k in keys}
    data = {
        "ATT": mean_z((1, z(R("attack"), era)), (1, z(R("storm"), era)), (1, z(R("check"), era)),
                      (1, z({k: R("offerPiece")[k] + R("offerPawn")[k] for k in keys}, era))),
        "DEF": mean_z((2, shrink(z(beyond("worse")), "worse")), (1, z({k: -rs(k) if rs(k) is not None else None for k in keys}, era))),
        "VIS": mean_z((1, z(R("threat"), era)), (1, z(R("offerPiece"), era)), (1, z(R("exchangeSac"), era))),
        "INT": mean_z((1, z(R("top"), era)), (1, shrink(z(speed), "fast", 300))),
        "STR": mean_z((1, z(R("quiet"), era)), (1, z(R("outpost"), era))),
        "END": mean_z((2, shrink(z(beyond("end")), "end")), (1, shrink(z(beyond("better")), "better"))),
        "OPN": mean_z((1, z(opening, era))),
        "FGT": mean_z((1, z({k: -habit(k, "draw_rate") if habit(k, "draw_rate") is not None else None for k in keys}, era)),
                      (1, z({k: -habit(k, "short_draws") if habit(k, "short_draws") is not None else None for k in keys}, era))),
    }
    cards = {}
    for k in keys:
        group, elo = info[k]
        rep = dict.fromkeys(NAMES, 0.0)
        for a, x in GROUP[group].items(): rep[a] += x
        for tok in REPUTE.get(k, "").split():
            a = tok.lstrip("+-"); rep[a] += 2.0 if tok.startswith("++") else 1.2 if tok.startswith("+") else -1.0
        c = [0.55 * max(-3, min(3, data[a][k])) + 0.45 * rep[a] for a in NAMES]
        mid = sum(c) / len(c)
        adj = elo + min(100, max(0, 2 * (2000 - end_year[k])))
        ovr = round(max(75, min(99, 80 + 17 * (adj - 2600) / 282)))
        cards[k] = {"ovr": ovr, "a": [int(max(50, min(99, round(ovr + 5 * (x - mid))))) for x in c],
                    "data": [round(data[a][k], 2) for a in NAMES]}
    return cards

if __name__ == "__main__":
    pat, info = players()
    keys = [k for k in json.load(open(os.path.join(WORK, "build.json")))["order"] if k in info and k in pat]
    want = [a for a in sys.argv[1:] if not a.startswith("--")] or keys
    todo = [k for k in want if "--again" in sys.argv or not os.path.exists(os.path.join(WORK, f"{k}.attr.json"))]
    if todo:
        with Pool(min(len(todo), max(1, (os.cpu_count() or 4) - 2))) as pool:
            for _ in pool.imap_unordered(measure, [(k, pat[k]) for k in todo]): pass
    cards = blend(keys, info)
    json.dump({"names": NAMES, "long": LONG, "players": {k: {"ovr": c["ovr"], "a": c["a"]} for k, c in cards.items()}},
              open(OUT, "w"), separators=(",", ":"))
    w = max(len(k) for k in keys)
    print(f"{'':{w}}  OVR  " + "  ".join(NAMES))
    for k in sorted(keys, key=lambda k: -cards[k]["ovr"]):
        print(f"{k:{w}}  {cards[k]['ovr']:3d}  " + "  ".join(f"{x:3d}" for x in cards[k]["a"]))
