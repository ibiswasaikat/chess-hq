# Step 4: learn each player's style weights from the moves they actually played, the same way the app uses them:
# a softmax over the legal moves of w . traits, where the traits include Maia-3's log probability.
#   python fit.py one <key>       first pass: the player alone, pulled toward plain Maia (data/<key>.fit.json)
#   python fit.py base            the average of all first passes: what these grandmasters share (data/base.json)
#   python fit.py two <key>       second pass: the player pulled toward that average instead, so the difference is their
#                                 own style (data/<key>.fit2.json), checked on positions held out of both passes
#   python fit.py three <key>     third pass: one set of weights per part of the game (opening, middlegame, endgame;
#                                 style.js phase()), each pulled toward their whole-game style; kept only if it predicts
#                                 their held-out moves better (data/<key>.fit3.json)
#   python fit.py adjust <key>    small changes to those weights for fast chess and for classical games, and for when
#                                 they are behind or ahead (Maia-3's expected score); each kept only if it predicts their
#                                 held-out moves better (data/<key>.fit5.json)
#   python fit.py basep           what the players share in each part of the game (data/base3.json)
#   python fit.py held <key>      how well the weights the app will play predict their held-out moves (data/<key>.fit4.json)
#   python fit.py combine <build.json>  writes styles.json and the opening books into the app, and data/report.json
# The app plays base + amp x (player - base) + the adjustments: amp is 1 when "True to life" is chosen, up to AMP (3)
# for "Exaggerated", so the style shows in a single game.
# For players still active (extract.py), recent positions count more when measuring, as the bots should play like them
# now; the second pass also tries weighting them more in training, and keeps that if it predicts better.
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
# Adjustments for the clock and the situation are pulled toward none, harder with fewer positions.
LAMA, SIT = 20.0, (0.3, 0.7)    # behind: Maia-3's expected score under 0.3; ahead: over 0.7
lama = lambda positions: LAMA * max(1.0, (10000 / max(positions, 1)) ** 2)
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

def load(key, min_ply=0, part=None, phases=False, extra=False):
    """part: 'fit' (9 in 10 positions), 'held' (every 10th) or None (all). phases: also return each position's part of the
    game. extra: instead return a dict per position: phase, fast (0/1), v (Maia-3's expected score), rw (recency weight)."""
    idx = json.load(open(f"{DIR}/{key}.idx.json")); K = idx["K"]
    X = np.fromfile(f"{DIR}/{key}.X.bin", np.float32).reshape(-1, K)
    n, y, ply = np.array(idx["n"]), np.array(idx["y"]), np.array(idx["ply"])
    keep = ply >= min_ply
    if part: keep &= (np.arange(len(n)) % 10 == 0) == (part == "held")
    out = pick(X, n, y, keep)
    if extra:
        N = len(n); get = lambda k, d: np.array(idx.get(k) or [d] * N)
        E = {"phase": get("phase", 1), "fast": get("fast", 0), "v": get("v", 0.5), "rw": recency(key, get("yr", 0))}
        return (*out, {k: v[keep] for k, v in E.items()})
    return (*out, np.array(idx["phase"])[keep]) if phases else out

def recency(key, yr):
    """How much each position counts toward how they play now: for players still active, half as much every HALF years
    back (a position of unknown date as if HALF years old); for the others, all the same. Averages 1."""
    m = json.load(open(f"{DIR}/{key}.meta.json"))
    if not m.get("active"): return np.ones(len(yr))
    half = json.load(open(f"{DIR}/{key}.book.json")).get("half", 6.0) if os.path.exists(f"{DIR}/{key}.book.json") else 6.0
    age = np.where(yr > 0, m["latest"] - yr, half).clip(0, None)
    w = 0.5 ** (age / half); return w / w.mean()

def pick(X, n, y, keep):
    """The positions where keep is true, with their rows of X."""
    off = np.concatenate([[0], np.cumsum(n)[:-1]])
    rows = np.concatenate([np.arange(o, o + c) for o, c in zip(off[keep], n[keep])] or [np.zeros(0, int)])
    return X[rows], n[keep], y[keep]

def segs(n):
    off = np.concatenate([[0], np.cumsum(n)[:-1]]); return off, np.repeat(np.arange(len(n)), n)

def scores(X, n, y, w, base=None):
    """Per position: log probability of the move played, and whether it was the model's top choice. base: scores per
    move already given by other weights, added to X @ w."""
    off, seg = segs(n); s = (X @ np.asarray(w, np.float32)).astype(np.float64)
    if base is not None: s = s + base
    m = np.maximum.reduceat(s, off); Z = np.add.reduceat(np.exp(s - m[seg]), off)
    return s[off + y] - m - np.log(Z), s[off + y] >= m

def mean(v, wt=None):
    return float(np.average(v, weights=wt)) if len(v) else float("nan")

def fit(X, n, y, lam, center, wts=None, base=None):
    """The weights that best predict the moves played, pulled toward center. wts: how much each position counts (default
    all 1). base: scores per move from other weights, fixed, so the fit is a change on top of them."""
    off, seg = segs(n); yi = off + y; center = np.asarray(center, np.float64)
    wts = np.ones(len(n)) if wts is None else np.asarray(wts, np.float64)
    wrow = wts[seg].astype(np.float32); Xy = (X[yi] * wts[:, None].astype(np.float32)).sum(0, dtype=np.float64)
    def f(w):
        s = (X @ w.astype(np.float32)).astype(np.float64)
        if base is not None: s = s + base
        m = np.maximum.reduceat(s, off); e = np.exp(s - m[seg]); Z = np.add.reduceat(e, off)
        ll = s[yi] - m - np.log(Z); p = (e / Z[seg]).astype(np.float32) * wrow
        grad = (X.T @ p).astype(np.float64) - Xy + lam * (w - center)
        return -(wts * ll).sum() + lam / 2 * ((w - center) ** 2).sum(), grad
    return minimize(f, center.copy(), jac=True, method="L-BFGS-B", options={"maxiter": 500}).x

def rows(n, keep):
    """The rows of X (one per legal move) of the positions where keep is true."""
    off = np.concatenate([[0], np.cumsum(n)[:-1]])
    return np.concatenate([np.arange(o, o + c) for o, c in zip(off[keep], n[keep])] or [np.zeros(0, int)])

def by_phase(X, n, phase, W):
    """Scores per move from per-phase weights W, each position with the weights for its part of the game."""
    seg = segs(n)[1]; s = np.zeros(len(X)); ph = phase[seg]
    for p, w in enumerate(W):
        m = ph == p
        if m.any(): s[m] = X[m] @ np.asarray(w, np.float32)
    return s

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
    X, n, y, E = load(key, 0, "fit", extra=True)
    XH, nH, yH, EH = load(key, 0, "held", extra=True); hw = EH["rw"]
    measure = lambda w: [mean(v, hw) for v in scores(XH, nH, yH, w)]
    w = fit(X, n, y, lam2(len(n)), b); recent = False
    if (E["rw"] != 1).any():     # still active: try counting recent positions more, and keep that if it predicts better
        wr = fit(X, n, y, lam2(len(n)), b, wts=E["rw"])
        if measure(wr)[0] > measure(w)[0]: w, recent = wr, True
    cand = {"plain Maia": plain(len(b)), "all players": b, "their style": w, f"x{AMP:g}": b + AMP * (w - b)}
    held = {k: measure(v) for k, v in cand.items()}
    json.dump({"w": w.tolist(), "held": held, "n_held": int(len(nH)), "recent": recent}, open(f"{DIR}/{key}.fit2.json", "w"))
    print(f"{key:11} held out {len(nH):5}{' (recent games count more)' if recent else ''}: "
          + "  ".join(f"{k} {ll:+.4f}/{top:.1%}" for k, (ll, top) in held.items()), flush=True)

def three(key):
    f2 = json.load(open(f"{DIR}/{key}.fit2.json")); w2 = np.array(f2["w"])
    X, n, y, E = load(key, 0, "fit", extra=True); ph, fw = E["phase"], E["rw"] if f2.get("recent") else None
    XH, nH, yH, EH = load(key, 0, "held", extra=True); phH, hw = EH["phase"], EH["rw"]
    wp, one_ll, one_top, by_ll, by_top, ws, counts = [], [], [], [], [], [], []
    for p in range(len(PHASES)):
        Xp, np_, yp = pick(X, n, y, ph == p)
        wp.append(fit(Xp, np_, yp, lam3(len(np_)), w2, wts=None if fw is None else fw[ph == p]) if len(np_) >= 200 else w2.copy())   # too few: their whole-game style
        XHp, nHp, yHp = pick(XH, nH, yH, phH == p); counts.append(int(len(np_)))
        if not len(nHp): continue
        a, b = scores(XHp, nHp, yHp, w2), scores(XHp, nHp, yHp, wp[p])
        one_ll.append(a[0]); one_top.append(a[1]); by_ll.append(b[0]); by_top.append(b[1]); ws.append(hw[phH == p])
    ws = np.concatenate(ws)
    one = [mean(np.concatenate(one_ll), ws), mean(np.concatenate(one_top), ws)]
    by = [mean(np.concatenate(by_ll), ws), mean(np.concatenate(by_top), ws)]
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

def groups(E):
    """The adjustments' groups of positions: by the clock, and by the situation (level positions get none)."""
    return {"slow": E["fast"] == 0, "fast": E["fast"] == 1}, {"behind": E["v"] < SIT[0], "ahead": E["v"] > SIT[1]}

def adjust(key):
    """Changes on top of the weights for each part of the game: one for classical games and one for fast chess, then
    one for when they are behind and one for when ahead. Each set is kept only if it predicts their held-out moves better."""
    recent = json.load(open(f"{DIR}/{key}.fit2.json")).get("recent")
    W = chosen(key)
    X, n, y, E = load(key, 0, "fit", extra=True); XH, nH, yH, EH = load(key, 0, "held", extra=True)
    fw, hw = (E["rw"] if recent else np.ones(len(n))), EH["rw"]
    s, sH = by_phase(X, n, E["phase"], W), by_phase(XH, nH, EH["phase"], W)
    segF, segH = segs(n)[1], segs(nH)[1]
    zero = np.zeros(X.shape[1])
    before = [mean(v, hw) for v in scores(XH, nH, yH, zero, sH)]
    out, now = {"held": {"before": before}, "counts": {}}, before
    for stage, (G, GH) in (("clock", (groups(E)[0], groups(EH)[0])), ("situation", (groups(E)[1], groups(EH)[1]))):
        deltas, s2, sH2 = {}, s.copy(), sH.copy()
        for g, keep in G.items():
            out["counts"][g] = int(keep.sum())
            if keep.sum() < 300: continue                  # too few positions to tell
            r = rows(n, keep)
            Xg, ng, yg = pick(X, n, y, keep)
            d = fit(Xg, ng, yg, lama(keep.sum()), zero, wts=fw[keep], base=s[r])
            deltas[g] = d
            s2[keep[segF]] += X[keep[segF]] @ d.astype(np.float32)
            mH = GH[g][segH]
            if mH.any(): sH2[mH] += XH[mH] @ d.astype(np.float32)
        after = [mean(v, hw) for v in scores(XH, nH, yH, zero, sH2)]
        kept = bool(deltas) and after[0] > now[0]
        out[stage] = {"kept": kept, "deltas": {g: d.tolist() for g, d in deltas.items()}}
        out["held"]["with " + stage] = after
        if kept: s, sH, now = s2, sH2, after
    out["held"]["final"] = now
    json.dump(out, open(f"{DIR}/{key}.fit5.json", "w"))
    print(f"{key:11} adjustments: clock {'kept' if out['clock']['kept'] else 'not kept'}, situation {'kept' if out['situation']['kept'] else 'not kept'}; "
          f"held out {before[0]:+.4f}/{before[1]:.1%} -> {now[0]:+.4f}/{now[1]:.1%}  {out['counts']}", flush=True)

def kept_deltas(key):
    """{group: weights} for the adjustments that were kept."""
    if not os.path.exists(f"{DIR}/{key}.fit5.json"): return {}
    f5 = json.load(open(f"{DIR}/{key}.fit5.json"))
    return {g: np.array(d) for st in ("clock", "situation") if f5[st]["kept"] for g, d in f5[st]["deltas"].items()}

def held(key):
    """How the weights the app plays when "Exaggerated" (AMP) predict their held-out moves, adjustments included (they
    are not exaggerated)."""
    XH, nH, yH, EH = load(key, 0, "held", extra=True)
    sH = by_phase(XH, nH, EH["phase"], played(key)); seg = segs(nH)[1]
    GT, GS = groups(EH)
    for g, d in kept_deltas(key).items():
        m = {**GT, **GS}[g][seg]
        if m.any(): sH[m] += XH[m] @ d.astype(np.float32)
    r = [mean(v, EH["rw"]) for v in scores(XH, nH, yH, np.zeros(XH.shape[1]), sH)]
    json.dump({"as played": r}, open(f"{DIR}/{key}.fit4.json", "w"))
    print(f"{key:11} as the app plays it exaggerated: {r[0]:+.4f}/{r[1]:.1%}", flush=True)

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
        # Adjustments that were kept: "at" for the clock (slow, fast), "as" for the situation (behind, ahead).
        for name, gs in (("at", ("slow", "fast")), ("as", ("behind", "ahead"))):
            ds = {g: [round(float(v), 4) for v in d] for g, d in kept_deltas(k).items() if g in gs}
            if ds: out[k][name] = ds
        if meta.get("habits"): out[k]["habits"] = meta["habits"]
        if meta.get("active"): out[k]["recent"] = True
    out["_"]["sit"] = list(SIT)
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
        adj = {}
        if os.path.exists(f"{DIR}/{k}.fit5.json"):
            f5 = json.load(open(f"{DIR}/{k}.fit5.json")); h["final"] = f5["held"]["final"]
            adj = {"clock": f5["clock"]["kept"], "situation": f5["situation"]["kept"]}
        rep[k] = {"games": meta["games"], "positions": meta["positions"], "held_out": f2["n_held"], "by_phase": phase_kept,
                  "recent": bool(f2.get("recent")), "fast_share": meta.get("fast_share"), **adj,
                  "held": {name: {"ll": round(v[0], 4), "top": round(v[1], 4)} for name, v in h.items()}}
    return rep

if __name__ == "__main__":
    mode = sys.argv[1]
    if mode == "one": one(sys.argv[2])
    elif mode == "base": base()
    elif mode == "two": two(sys.argv[2])
    elif mode == "three": three(sys.argv[2])
    elif mode == "adjust": adjust(sys.argv[2])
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
