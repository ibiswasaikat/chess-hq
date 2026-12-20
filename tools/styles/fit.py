# Step 4: learn each player's style weights from the moves they actually played, the same way the app uses them:
# a softmax over the legal moves of w . traits, where the traits include Maia-3's log probability.
#   python fit.py one <key>       first pass: the player alone, pulled toward plain Maia (data/<key>.fit.json)
#   python fit.py base            the average of all first passes: what these grandmasters share (data/base.json)
#   python fit.py two <key>       second pass: the player pulled toward that average instead, so the difference is their
#                                 own style (data/<key>.fit2.json), checked on positions held out of both passes
#   python fit.py three <key>     third pass: one set of weights per part of the game (opening, middlegame, endgame;
#                                 style.js phase()), each pulled toward their whole-game style; kept only if it predicts
#                                 their held-out moves better (data/<key>.fit3.json)
#   python fit.py basep           what the players share in each part of the game (data/base3.json)
#   python fit.py held <key>      how well the weights the app will play predict their held-out moves (data/<key>.fit4.json)
#   python fit.py combine <build.json>  writes styles.json and the opening books into the app, and data/report.json
# The app plays base + AMP x (player - base): each player's own style, exaggerated so it shows in a single game.
# STYLE_DATA sets the folder for the intermediate files (default data/), STYLE_OUT where combine writes (default the app).
import glob, json, os, shutil, sys
from collections import Counter
import numpy as np
from scipy.optimize import minimize

HERE = os.path.dirname(os.path.abspath(__file__))
DIR = os.environ.get("STYLE_DATA") or os.path.join(HERE, "data")
WEB = os.path.join(HERE, "..", "..", "HumanChess", "web")
OUT = os.environ.get("STYLE_OUT") or WEB
LAM1, LAM2, AMP, LATE = 10.0, 10.0, 3.0, 24  # pull strengths; exaggeration; facts only count moves from ply 24 on (past the book)
# Fewer games make a noisier style, and exaggerating it would mostly exaggerate the noise, so they are pulled harder.
lam2 = lambda positions: LAM2 * max(1.0, (40000 / positions) ** 2)
# Each part of the game has about a third of the positions, so the same pull starts a third as far up.
LAM3, PHASES = 10.0, ("opening", "middlegame", "endgame")
lam3 = lambda positions: LAM3 * max(1.0, (13000 / max(positions, 1)) ** 2)
PHRASE = {
    "capture": "Captures", "trade": "Trades pieces evenly", "offerPiece": "Offers up a piece", "offerPawn": "Offers a pawn",
    "attack": "Adds pressure around the king", "pawn": "Pushes pawns", "rookPawn": "Pushes the a- and h-pawns", "storm": "Storms the enemy king with pawns",
    "kingEarly": "Moves the king early", "back": "Pulls pieces back", "forward": "Moves pieces forward",
    "knight": "Moves knights", "bishop": "Moves bishops", "rook": "Moves rooks", "queen": "Moves the queen", "centre": "Plays into the centre",
    "check": "Gives check", "queenTrade": "Offers queen trades", "openFile": "Puts rooks on open files", "outpost": "Puts knights on outposts",
    "rim": "Puts knights on the rim", "bxn": "Takes knights with bishops", "nxb": "Takes bishops with knights", "passer": "Pushes passed pawns",
    "threat": "Makes direct threats", "spoil": "Damages the opponent's pawns", "badPawns": "Accepts doubled or isolated pawns",
    "loosen": "Pushes the pawns in front of their own king", "tradeAhead": "Trades pieces when ahead", "restrict": "Takes squares from the opponent's pieces",
    "exchangeSac": "Gives up a rook for a minor piece", "quiet": "Plays quiet moves",
}   # no kingLate: endgame king moves mostly measure how often someone reaches endgames
SHARP, CALM = ["offerPiece", "offerPawn", "exchangeSac", "storm", "attack"], ["trade", "queenTrade", "restrict", "quiet"]

def load(key, min_ply=0, part=None, phases=False):
    """part: 'fit' (9 in 10 positions), 'held' (every 10th) or None (all). phases: also return each position's part of the game."""
    idx = json.load(open(f"{DIR}/{key}.idx.json")); K = idx["K"]
    X = np.fromfile(f"{DIR}/{key}.X.bin", np.float32).reshape(-1, K)
    n, y, ply = np.array(idx["n"]), np.array(idx["y"]), np.array(idx["ply"])
    keep = ply >= min_ply
    if part: keep &= (np.arange(len(n)) % 10 == 0) == (part == "held")
    out = pick(X, n, y, keep)
    return (*out, np.array(idx["phase"])[keep]) if phases else out

def pick(X, n, y, keep):
    """The positions where keep is true, with their rows of X."""
    off = np.concatenate([[0], np.cumsum(n)[:-1]])
    rows = np.concatenate([np.arange(o, o + c) for o, c in zip(off[keep], n[keep])] or [np.zeros(0, int)])
    return X[rows], n[keep], y[keep]

def segs(n):
    off = np.concatenate([[0], np.cumsum(n)[:-1]]); return off, np.repeat(np.arange(len(n)), n)

def scores(X, n, y, w):
    """Per position: log probability of the move played, and whether it was the model's top choice."""
    off, seg = segs(n); s = (X @ np.asarray(w, np.float32)).astype(np.float64)
    m = np.maximum.reduceat(s, off); Z = np.add.reduceat(np.exp(s - m[seg]), off)
    return s[off + y] - m - np.log(Z), s[off + y] >= m

def fit(X, n, y, lam, center):
    off, seg = segs(n); yi = off + y; center = np.asarray(center, np.float64)
    def f(w):
        s = (X @ w.astype(np.float32)).astype(np.float64)
        m = np.maximum.reduceat(s, off); e = np.exp(s - m[seg]); Z = np.add.reduceat(e, off)
        ll = s[yi] - m - np.log(Z); p = (e / Z[seg]).astype(np.float32)
        grad = (X.T @ p).astype(np.float64) - X[yi].sum(0, dtype=np.float64) + lam * (w - center)
        return -ll.sum() + lam / 2 * ((w - center) ** 2).sum(), grad
    return minimize(f, center.copy(), jac=True, method="L-BFGS-B", options={"maxiter": 500}).x

def plain(K):
    w = np.zeros(K); w[0] = 1.0; return w   # plain Maia: weight 1 on its log probability, nothing else

def one(key):
    X, n, y = load(key, 0, "fit")
    w = fit(X, n, y, LAM1, plain(X.shape[1]))
    XL, nL, yL = load(key, LATE); off, _ = segs(nL)
    rates = (XL[off + yL] > 0).mean(0)     # how often the move they chose has each trait, past the opening
    json.dump({"w": w.tolist(), "rates": rates.tolist(), "n_late": int(len(nL)), "n": int(len(n))}, open(f"{DIR}/{key}.fit.json", "w"))
    print(f"{key:11} first pass on {len(n)} positions", flush=True)

def base():
    fits = sorted(glob.glob(f"{DIR}/*.fit.json"))
    W = np.array([json.load(open(f))["w"] for f in fits])
    json.dump({"w": W.mean(0).tolist(), "players": len(fits)}, open(f"{DIR}/base.json", "w"))
    print(f"base: average of {len(fits)} players")

def two(key):
    b = np.array(json.load(open(f"{DIR}/base.json"))["w"])
    X, n, y = load(key, 0, "fit")
    w = fit(X, n, y, lam2(len(n)), b)
    XH, nH, yH = load(key, 0, "held")
    rows = {"plain Maia": plain(len(b)), "all players": b, "their style": w, f"x{AMP:g}": b + AMP * (w - b)}
    held = {k: [float(v.mean()) for v in scores(XH, nH, yH, v)] for k, v in rows.items()}
    json.dump({"w": w.tolist(), "held": held, "n_held": int(len(nH))}, open(f"{DIR}/{key}.fit2.json", "w"))
    print(f"{key:11} held out {len(nH):5}: " + "  ".join(f"{k} {ll:+.4f}/{top:.1%}" for k, (ll, top) in held.items()), flush=True)

def three(key):
    w2 = np.array(json.load(open(f"{DIR}/{key}.fit2.json"))["w"])
    X, n, y, ph = load(key, 0, "fit", phases=True)
    XH, nH, yH, phH = load(key, 0, "held", phases=True)
    wp, one_ll, one_top, by_ll, by_top, counts = [], [], [], [], [], []
    for p in range(len(PHASES)):
        Xp, np_, yp = pick(X, n, y, ph == p)
        wp.append(fit(Xp, np_, yp, lam3(len(np_)), w2) if len(np_) >= 200 else w2.copy())   # too few: their whole-game style
        XHp, nHp, yHp = pick(XH, nH, yH, phH == p); counts.append(int(len(np_)))
        if not len(nHp): continue
        a, b = scores(XHp, nHp, yHp, w2), scores(XHp, nHp, yHp, wp[p])
        one_ll.append(a[0]); one_top.append(a[1]); by_ll.append(b[0]); by_top.append(b[1])
    one = [float(np.concatenate(one_ll).mean()), float(np.concatenate(one_top).mean())]
    by = [float(np.concatenate(by_ll).mean()), float(np.concatenate(by_top).mean())]
    keep = by[0] > one[0]
    json.dump({"wp": [w.tolist() for w in wp], "keep": bool(keep), "counts": counts, "held": {"one style": one, "by phase": by}},
              open(f"{DIR}/{key}.fit3.json", "w"))
    print(f"{key:11} by phase {counts}: one style {one[0]:+.4f}/{one[1]:.1%}  by phase {by[0]:+.4f}/{by[1]:.1%}  "
          f"{'kept' if keep else 'not kept'}", flush=True)

def chosen(key):
    """The weights a player ends up with in each part of the game: by phase if that was kept, else their whole-game style."""
    f3 = json.load(open(f"{DIR}/{key}.fit3.json"))
    w2 = json.load(open(f"{DIR}/{key}.fit2.json"))["w"]
    return [np.array(w) for w in f3["wp"]] if f3["keep"] else [np.array(w2)] * len(PHASES)

def basep():
    keys = [f.split("/")[-1][:-len(".fit3.json")] for f in sorted(glob.glob(f"{DIR}/*.fit3.json"))]
    W = np.array([chosen(k) for k in keys])           # players x phases x traits
    json.dump({"w": W.mean(0).tolist(), "players": len(keys)}, open(f"{DIR}/base3.json", "w"))
    print(f"base by phase: average of {len(keys)} players")

def played(key):
    """The weights the app plays in each part of the game: shared + AMP x their own difference."""
    if json.load(open(f"{DIR}/{key}.fit3.json"))["keep"]:
        bp = np.array(json.load(open(f"{DIR}/base3.json"))["w"])
        return [bp[p] + AMP * (w - bp[p]) for p, w in enumerate(chosen(key))]
    b, w2 = np.array(json.load(open(f"{DIR}/base.json"))["w"]), np.array(json.load(open(f"{DIR}/{key}.fit2.json"))["w"])
    return [b + AMP * (w2 - b)] * len(PHASES)

def held(key):
    XH, nH, yH, phH = load(key, 0, "held", phases=True)
    ll, top = [], []
    for p, w in enumerate(played(key)):
        Xp, np_, yp = pick(XH, nH, yH, phH == p)
        if len(np_): a = scores(Xp, np_, yp, w); ll.append(a[0]); top.append(a[1])
    r = [float(np.concatenate(ll).mean()), float(np.concatenate(top).mean())]
    json.dump({"as played": r}, open(f"{DIR}/{key}.fit4.json", "w"))
    print(f"{key:11} as the app plays it: {r[0]:+.4f}/{r[1]:.1%}", flush=True)

def san_first(u, after=None):
    import chess
    b = chess.Board()
    if after: b.push_uci(after)
    return b.san(chess.Move.from_uci(u))

def combine(keys, labels, names, traits):
    b = np.array(json.load(open(f"{DIR}/base.json"))["w"])
    fits = {k: json.load(open(f"{DIR}/{k}.fit.json")) for k in keys}
    fit2 = {k: json.load(open(f"{DIR}/{k}.fit2.json")) for k in keys}
    metas = {k: json.load(open(f"{DIR}/{k}.meta.json")) for k in keys}
    R = np.array([fits[k]["rates"] for k in keys]); avg = R.mean(0); N = len(keys)
    rel = (R - avg) / np.where(avg > 0, avg, 1)
    j = {t: traits.index(t) for t in traits}
    sharp = rel[:, [j[t] for t in SHARP]].mean(1) - rel[:, [j[t] for t in CALM]].mean(1)   # + takes risks, - keeps control
    out = {"_": {"base": [round(float(v), 4) for v in b], "amp": AMP}}
    phased = os.path.exists(f"{DIR}/base3.json") and all(os.path.exists(f"{DIR}/{k}.fit3.json") for k in keys)
    if phased:
        bp = np.array(json.load(open(f"{DIR}/base3.json"))["w"])
        out["_"]["bp"] = [[round(float(v), 4) for v in w] for w in bp]
    for i, k in enumerate(keys):
        meta, f = metas[k], fits[k]
        fw, re4 = Counter(meta["first_w"]), Counter(meta["reply_e4"])
        facts = []
        if fw:
            u, c = fw.most_common(1)[0]; t = f"Opens 1.{san_first(u)} in {round(100 * c / sum(fw.values()))}% of games as White"
            if re4:
                v, d = re4.most_common(1)[0]; t += f" and answers 1.e4 with 1...{san_first(v, 'e2e4')} in {round(100 * d / sum(re4.values()))}%"
            facts.append(t + ".")
        # Up to two traits where they clearly differ from everyone else: at least 4% apart, 3 standard errors, and not too rare.
        cand = []
        for jj, tr in enumerate(traits):
            if tr not in PHRASE or avg[jj] < 0.01: continue
            p, a, n = R[i, jj], avg[jj], f["n_late"]
            z = (p - a) / np.sqrt(a * (1 - a) / n)
            if abs(rel[i, jj]) >= 0.04 and abs(z) >= 3: cand.append((abs(rel[i, jj]), tr, rel[i, jj]))
        for _, tr, r in sorted(cand, reverse=True)[:2]:
            facts.append(f"{PHRASE[tr]} {round(abs(r) * 100)}% {'more' if r > 0 else 'less'} often than the {N}-player average.")
        if len(facts) < 2: facts.append(f"Plays close to the {N}-player average once the opening is over.")
        d = np.array(fit2[k]["w"]) - b
        out[k] = {"name": names[k], "label": labels[k], "d": [round(float(v), 4) for v in d], "sharp": round(float(sharp[i]), 3),
                  "facts": facts, "games": meta["games"]}
        if phased and json.load(open(f"{DIR}/{k}.fit3.json"))["keep"]:
            out[k]["dp"] = [[round(float(v), 4) for v in w - bp[p]] for p, w in enumerate(chosen(k))]
    return out

def report(keys):
    """How like each player their bot is: the share of held-out positions (never trained on) where its first choice was
    the move they really played, and the average log probability it gave that move."""
    rep = {}
    for k in keys:
        meta, f2 = json.load(open(f"{DIR}/{k}.meta.json")), json.load(open(f"{DIR}/{k}.fit2.json"))
        h = {"maia": f2["held"]["plain Maia"], "shared": f2["held"]["all players"], "style": f2["held"]["their style"]}
        if os.path.exists(f"{DIR}/{k}.fit3.json"):
            f3 = json.load(open(f"{DIR}/{k}.fit3.json")); h["by phase"] = f3["held"]["by phase"]; phase_kept = f3["keep"]
        else: phase_kept = False
        if os.path.exists(f"{DIR}/{k}.fit4.json"): h["as played"] = json.load(open(f"{DIR}/{k}.fit4.json"))["as played"]
        rep[k] = {"games": meta["games"], "positions": meta["positions"], "held_out": f2["n_held"], "by_phase": phase_kept,
                  "held": {name: {"ll": round(v[0], 4), "top": round(v[1], 4)} for name, v in h.items()}}
    return rep

if __name__ == "__main__":
    mode = sys.argv[1]
    if mode == "one": one(sys.argv[2])
    elif mode == "base": base()
    elif mode == "two": two(sys.argv[2])
    elif mode == "three": three(sys.argv[2])
    elif mode == "basep": basep()
    elif mode == "held": held(sys.argv[2])
    elif mode == "combine":
        cfg = json.load(open(sys.argv[2]))                 # {"order": [...], "labels": {...}, "names": {...}, "traits": [...]}
        out = combine(cfg["order"], cfg["labels"], cfg["names"], cfg["traits"])
        os.makedirs(OUT, exist_ok=True)
        json.dump(out, open(f"{OUT}/styles.json", "w"), ensure_ascii=False, separators=(",", ":"))
        for k in cfg["order"]: shutil.copyfile(f"{DIR}/book-{k}.json", f"{OUT}/book-{k}.json")
        json.dump(report(cfg["order"]), open(f"{DIR}/report.json", "w"), indent=1)
        for k in cfg["order"]: print(f"{k:11} {out[k]['games']:6} games  sharp {out[k]['sharp']:+.2f} | " + " | ".join(out[k]["facts"]))
