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
# The app plays base + amp x (player - base) + the adjustments: amp is 1 when "Authentic" is chosen and AMP (3) when
# "Amplified", so the style shows in a single game.
# For players still active (extract.py), recent positions count more when measuring, as the bots should play like them
# now; the second pass also tries weighting them more in training, and keeps that if it predicts better. Players with
# best years in peaks.tsv are weighted toward those years instead, the same way, and their facts come mostly from them.
# STYLE_DATA sets the folder for the intermediate files (default data/), STYLE_OUT where combine writes (default the app).
import glob, json, os, shutil, sys
from collections import Counter
import numpy as np
from scipy.optimize import minimize

HERE = os.path.dirname(os.path.abspath(__file__))
DIR = os.environ.get("STYLE_DATA") or os.path.join(HERE, "data")
WEB = os.path.join(HERE, "..", "..", "AI0", "web")
OUT = os.environ.get("STYLE_OUT") or WEB
# The network view (STYLE_VIEW=net): the same steps on top of the player network (net.py) instead of plain Maia-3, with
# their results in <data>/net/. Positions come from the same files, with the three traits that come from the network
# (logp, top, logpEnd) taken from the player network's numbers (<key>.Xn.bin, from features.mjs).
NETV = os.environ.get("STYLE_VIEW") == "net"
R = os.path.join(DIR, "net") if NETV else DIR
NET_TRAITS = 3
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
    if NETV: X[:, :NET_TRAITS] = np.fromfile(f"{DIR}/{key}.Xn.bin", np.float32).reshape(-1, NET_TRAITS)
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
    if m.get("era"):   # the years they are best known for (peaks.tsv) count fully, others less the further away
        a, b = m["era"]; h = m.get("era_half", 3.0)
        dist = np.where(yr <= 0, h, np.where(yr < a, a - yr, np.where(yr > b, yr - b, 0)))
        w = 0.5 ** (dist / h); return w / w.mean()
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
    XL, nL, yL, EL = load(key, LATE, extra=True); off, _ = segs(nL)
    # How often the move they chose has each trait, past the opening; for a player with best years, mostly from those.
    era = bool(json.load(open(f"{DIR}/{key}.meta.json")).get("era"))
    rw = EL["rw"] if era else np.ones(len(nL))
    rates = np.average(XL[off + yL] > 0, axis=0, weights=rw)
    n_eff = int(rw.sum() ** 2 / (rw ** 2).sum())     # as many positions as the weighted ones are worth
    json.dump({"w": w.tolist(), "rates": rates.tolist(), "n_late": n_eff, "n": int(len(n))}, open(f"{R}/{key}.fit.json", "w"))
    print(f"{key:11} first pass on {len(n)} positions", flush=True)

def base():
    fits = sorted(glob.glob(f"{R}/*.fit.json"))
    W = np.array([json.load(open(f))["w"] for f in fits])
    json.dump({"w": W.mean(0).tolist(), "players": len(fits)}, open(f"{R}/base.json", "w"))
    print(f"base: average of {len(fits)} players")

def two(key):
    b = np.array(json.load(open(f"{R}/base.json"))["w"])
    X, n, y, E = load(key, 0, "fit", extra=True)
    XH, nH, yH, EH = load(key, 0, "held", extra=True); hw = EH["rw"]
    measure = lambda w: [mean(v, hw) for v in scores(XH, nH, yH, w)]
    w = fit(X, n, y, lam2(len(n)), b); recent = False
    if (E["rw"] != 1).any():     # still active: try counting recent positions more, and keep that if it predicts better
        wr = fit(X, n, y, lam2(len(n)), b, wts=E["rw"])
        if measure(wr)[0] > measure(w)[0]: w, recent = wr, True
    cand = {"plain Maia": plain(len(b)), "all players": b, "their style": w, f"x{AMP:g}": b + AMP * (w - b)}
    held = {k: measure(v) for k, v in cand.items()}
    json.dump({"w": w.tolist(), "held": held, "n_held": int(len(nH)), "recent": recent}, open(f"{R}/{key}.fit2.json", "w"))
    print(f"{key:11} held out {len(nH):5}{' (recent games count more)' if recent else ''}: "
          + "  ".join(f"{k} {ll:+.4f}/{top:.1%}" for k, (ll, top) in held.items()), flush=True)

def three(key):
    f2 = json.load(open(f"{R}/{key}.fit2.json")); w2 = np.array(f2["w"])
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
              open(f"{R}/{key}.fit3.json", "w"))
    print(f"{key:11} by phase {counts}: one style {one[0]:+.4f}/{one[1]:.1%}  by phase {by[0]:+.4f}/{by[1]:.1%}  "
          f"{'kept' if keep else 'not kept'}", flush=True)

def chosen(key, res=None):
    """The weights a player ends up with in each part of the game: by phase if that was kept, else their whole-game style."""
    res = res or R
    f3 = json.load(open(f"{res}/{key}.fit3.json"))
    w2 = json.load(open(f"{res}/{key}.fit2.json"))["w"]
    return [np.array(w) for w in f3["wp"]] if f3["keep"] else [np.array(w2)] * len(PHASES)

def basep():
    keys = [f.split("/")[-1][:-len(".fit3.json")] for f in sorted(glob.glob(f"{R}/*.fit3.json"))]
    W = np.array([chosen(k) for k in keys])           # players x phases x traits
    json.dump({"w": W.mean(0).tolist(), "players": len(keys)}, open(f"{R}/base3.json", "w"))
    print(f"base by phase: average of {len(keys)} players")

def played(key, sig=None, res=None):
    """The weights the app plays in each part of the game when Amplified: shared + their own difference, with AMP x the
    difference on their trademark traits (sig), or on every trait when sig is None (how Amplified played before).
    res: the folder of the results to use (default this view's)."""
    res = res or R
    amp = np.full(len(np.atleast_1d(json.load(open(f"{res}/base.json"))["w"])), AMP if sig is None else 1.0)
    if sig is not None: amp[list(sig)] = AMP
    if json.load(open(f"{res}/{key}.fit3.json"))["keep"]:
        bp = np.array(json.load(open(f"{res}/base3.json"))["w"])
        return [bp[p] + amp * (w - bp[p]) for p, w in enumerate(chosen(key, res))]
    b, w2 = np.array(json.load(open(f"{res}/base.json"))["w"]), np.array(json.load(open(f"{res}/{key}.fit2.json"))["w"])
    return [b + amp * (w2 - b)] * len(PHASES)

def push(key, sig):
    """What Amplified adds on top of the player network, in each part of the game: (AMP - 1) x their difference from the
    other players as learned on plain Maia-3, on their trademark traits only. On plain Maia-3 Amplified is shared +
    AMP x difference, which is the same as their style + this, so both turn their trademarks up by the same amount."""
    one, amp = played(key, [], DIR), played(key, sig, DIR)
    return [a - o for a, o in zip(amp, one)]

SIG_MAX = 4
def distinct(keys, traits):
    """For each player, the traits where the moves they choose past the opening clearly differ from the other players':
    at least 4% apart, 3 standard errors, and not too rare. [(how far apart, trait index, relative difference)], largest first."""
    fits = [json.load(open(f"{DIR}/{k}.fit.json")) for k in keys]
    R = np.array([f["rates"] for f in fits]); avg = R.mean(0)
    rel = (R - avg) / np.where(avg > 0, avg, 1); out = {}
    for i, k in enumerate(keys):
        cand = []
        for j, tr in enumerate(traits):
            if tr not in PHRASE or avg[j] < 0.01: continue
            z = (R[i, j] - avg[j]) / np.sqrt(avg[j] * (1 - avg[j]) / fits[i]["n_late"])
            if abs(rel[i, j]) >= 0.04 and abs(z) >= 3: cand.append((abs(rel[i, j]), j, rel[i, j]))
        out[k] = sorted(cand, reverse=True)
    return out, R, avg, rel

def signature(key, dist=None):
    """Their trademark traits, which Amplified turns up: the clearest of their differences from the other players
    (distinct()), up to SIG_MAX, where their own learned style leans the same way. Always from plain Maia-3's results."""
    if dist is None:
        cfg = json.load(open(f"{DIR}/build.json")); dist = distinct(cfg["order"], cfg["traits"])[0]
    b, w2 = np.array(json.load(open(f"{DIR}/base.json"))["w"]), np.array(json.load(open(f"{DIR}/{key}.fit2.json"))["w"])
    d = w2 - b
    return [j for _, j, r in dist[key] if d[j] != 0 and np.sign(d[j]) == np.sign(r)][:SIG_MAX]

def groups(E):
    """The adjustments' groups of positions: by the clock, and by the situation (level positions get none)."""
    return {"slow": E["fast"] == 0, "fast": E["fast"] == 1}, {"behind": E["v"] < SIT[0], "ahead": E["v"] > SIT[1]}

def adjust(key):
    """Changes on top of the weights for each part of the game: one for classical games and one for fast chess, then
    one for when they are behind and one for when ahead. Each set is kept only if it predicts their held-out moves better."""
    recent = json.load(open(f"{R}/{key}.fit2.json")).get("recent")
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
    json.dump(out, open(f"{R}/{key}.fit5.json", "w"))
    print(f"{key:11} adjustments: clock {'kept' if out['clock']['kept'] else 'not kept'}, situation {'kept' if out['situation']['kept'] else 'not kept'}; "
          f"held out {before[0]:+.4f}/{before[1]:.1%} -> {now[0]:+.4f}/{now[1]:.1%}  {out['counts']}", flush=True)

def kept_deltas(key):
    """{group: weights} for the adjustments that were kept."""
    if not os.path.exists(f"{R}/{key}.fit5.json"): return {}
    f5 = json.load(open(f"{R}/{key}.fit5.json"))
    return {g: np.array(d) for st in ("clock", "situation") if f5[st]["kept"] for g, d in f5[st]["deltas"].items()}

def held(key):
    """How the weights the app plays when "Amplified" (AMP) predict their held-out moves, adjustments included (they
    are not amplified)."""
    XH, nH, yH, EH = load(key, 0, "held", extra=True); seg = segs(nH)[1]
    GT, GS = groups(EH); sig = signature(key); res = {}
    alone = False
    if NETV:   # on the player network: their network style, plus the trademark push from plain Maia-3
        W, P = chosen(key), push(key, sig)
        # Their style on top is kept only if it predicts better than the network alone (with their code).
        f2, f5 = json.load(open(f"{R}/{key}.fit2.json")), json.load(open(f"{R}/{key}.fit5.json"))
        if f5["held"]["final"][0] < f2["held"]["plain Maia"][0]: W, alone = [plain(XH.shape[1])] * len(PHASES), True
        ways = (("as played", [w + p for w, p in zip(W, P)]), ("authentic", W))
    else:
        ways = (("as played", played(key, sig)), ("all amplified", played(key, None)))
    for name, Wp in ways:
        sH = by_phase(XH, nH, EH["phase"], Wp)
        for g, d in ({} if alone else kept_deltas(key)).items():
            m = {**GT, **GS}[g][seg]
            if m.any(): sH[m] += XH[m] @ d.astype(np.float32)
        res[name] = [mean(v, EH["rw"]) for v in scores(XH, nH, yH, np.zeros(XH.shape[1]), sH)]
    json.dump({**res, "sig": sig, **({"alone": True} if alone else {})}, open(f"{R}/{key}.fit4.json", "w"))
    r, o = res["as played"], res.get("all amplified") or res["authentic"]
    print(f"{key:11} amplified on {len(sig)} trademark traits: {r[0]:+.4f}/{r[1]:.1%}  "
          f"({'authentic' if NETV else 'every trait'}: {o[0]:+.4f}/{o[1]:.1%})", flush=True)

def r4(w): return [round(float(v), 4) for v in w]

def net_part(keys):
    """The network view's results, for combine (in the plain view) to add to styles.json: the shared weights and each
    player's own difference, as combine writes them for plain Maia-3, and how well they predict the held-out moves."""
    b = np.array(json.load(open(f"{R}/base.json"))["w"])
    out = {"_": {"base": r4(b)}, "players": {}}
    phased = os.path.exists(f"{R}/base3.json")
    if phased:
        bp = np.array(json.load(open(f"{R}/base3.json"))["w"]); out["_"]["bp"] = [r4(w) for w in bp]
    for k in keys:
        f2, f4, f5 = (json.load(open(f"{R}/{k}{x}.json")) for x in (".fit2", ".fit4", ".fit5"))
        if f4.get("alone"):    # their style on top didn't help (held()): the network alone, with their code
            out["players"][k] = {"d": r4(plain(len(b)) - b), "held": {"network": f2["held"]["plain Maia"], "style": f2["held"]["their style"],
                                 "final": f4["authentic"], "as played": f4["as played"]}}
            continue
        e = {"d": r4(np.array(f2["w"]) - b)}
        if phased and json.load(open(f"{R}/{k}.fit3.json"))["keep"]:
            e["dp"] = [r4(w - bp[p]) for p, w in enumerate(chosen(k))]
        for name, gs in (("at", ("slow", "fast")), ("as", ("behind", "ahead"))):
            ds = {g: r4(d) for g, d in kept_deltas(k).items() if g in gs}
            if ds: e[name] = ds
        e["held"] = {"network": f2["held"]["plain Maia"], "style": f2["held"]["their style"], "final": f5["held"]["final"],
                     "as played": f4["as played"]}
        out["players"][k] = e
    return out

def with_network(out, keys):
    """Adds the player network to styles.json (combine's out) for each player it predicts better than plain Maia-3:
    net: their code for the network (net.py) and their style on top of it. Returns those players."""
    path, cpath = f"{DIR}/net/net.json", f"{DIR}/net/codes.json"
    if not (os.path.exists(path) and os.path.exists(cpath)): return set()
    net, codes, used = json.load(open(path)), json.load(open(cpath)), set()
    for k in keys:
        e = net["players"].get(k)
        plain_final = json.load(open(f"{DIR}/{k}.fit5.json"))["held"]["final"]
        if e and k in codes and e["held"]["final"][0] > plain_final[0]:
            out[k]["net"] = {"code": r4(codes[k]), **{x: e[x] for x in ("d", "dp", "at", "as") if x in e}}
            used.add(k)
    if used: out["_"]["net"] = net["_"]
    return used

def san_first(u, after=None):
    import chess
    b = chess.Board()
    if after: b.push_uci(after)
    return b.san(chess.Move.from_uci(u))

def combine(keys, labels, names, traits):
    """styles.json from plain Maia-3's results (with_network() adds the network's)."""
    b = np.array(json.load(open(f"{DIR}/base.json"))["w"])
    fits = {k: json.load(open(f"{DIR}/{k}.fit.json")) for k in keys}
    fit2 = {k: json.load(open(f"{DIR}/{k}.fit2.json")) for k in keys}
    metas = {k: json.load(open(f"{DIR}/{k}.meta.json")) for k in keys}
    dist, R, avg, rel = distinct(keys, traits); N = len(keys)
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
            u, c = fw.most_common(1)[0]
            t = (f"In {meta['era'][0]}–{meta['era'][1]}, opened" if meta.get("era") else "Opens") + \
                f" 1.{san_first(u)} in {round(100 * c / sum(fw.values()))}% of games as White"
            if re4:
                v, d = re4.most_common(1)[0]
                t += f" and {'answered' if meta.get('era') else 'answers'} 1.e4 with 1...{san_first(v, 'e2e4')} in {round(100 * d / sum(re4.values()))}%"
            facts.append(t + ".")
        # Up to two traits where they clearly differ from everyone else (distinct()).
        for _, jj, r in dist[k][:2]:
            facts.append(f"{PHRASE[traits[jj]]} {round(abs(r) * 100)}% {'more' if r > 0 else 'less'} often than the {N}-player average.")
        if len(facts) < 2: facts.append(f"Plays close to the {N}-player average once the opening is over.")
        d = np.array(fit2[k]["w"]) - b
        out[k] = {"name": names[k], "label": labels[k], "d": [round(float(v), 4) for v in d], "sharp": round(float(sharp[i]), 3),
                  "facts": facts, "games": meta["games"], "sig": signature(k, dist)}
        if phased and json.load(open(f"{DIR}/{k}.fit3.json"))["keep"]:
            out[k]["dp"] = [[round(float(v), 4) for v in w - bp[p]] for p, w in enumerate(chosen(k))]
        # Adjustments that were kept: "at" for the clock (slow, fast), "as" for the situation (behind, ahead).
        for name, gs in (("at", ("slow", "fast")), ("as", ("behind", "ahead"))):
            ds = {g: [round(float(v), 4) for v in d] for g, d in kept_deltas(k).items() if g in gs}
            if ds: out[k][name] = ds
        if meta.get("habits"): out[k]["habits"] = meta["habits"]
        if meta.get("era"): out[k]["era"] = list(meta["era"])
        elif meta.get("active"): out[k]["recent"] = True
    out["_"]["sit"] = list(SIT)
    return out

def report(keys, net_used=()):
    """How like each player their bot is: the share of held-out positions (never trained on) where its first choice was
    the move they really played, and the average log probability it gave that move. For players on the player network
    (net_used), final and as played are on top of it, plain the same on plain Maia-3, and network the network alone."""
    rep = {}
    net = json.load(open(f"{DIR}/net/net.json"))["players"] if net_used else {}
    for k in keys:
        meta, f2 = json.load(open(f"{DIR}/{k}.meta.json")), json.load(open(f"{R}/{k}.fit2.json"))
        h = {"maia": f2["held"]["plain Maia"], "shared": f2["held"]["all players"], "style": f2["held"]["their style"]}
        if os.path.exists(f"{R}/{k}.fit3.json"):
            f3 = json.load(open(f"{R}/{k}.fit3.json")); h["by phase"] = f3["held"]["by phase"]; phase_kept = f3["keep"]
        else: phase_kept = False
        if os.path.exists(f"{R}/{k}.fit4.json"):
            f4 = json.load(open(f"{R}/{k}.fit4.json")); h["as played"] = f4["as played"]
            if "all amplified" in f4: h["all amplified"] = f4["all amplified"]
        adj = {}
        if os.path.exists(f"{R}/{k}.fit5.json"):
            f5 = json.load(open(f"{R}/{k}.fit5.json")); h["final"] = f5["held"]["final"]
            adj = {"clock": f5["clock"]["kept"], "situation": f5["situation"]["kept"]}
        if k in net_used:
            e = net[k]["held"]; h["plain"] = h.get("final"); h["plain as played"] = h.get("as played")
            h.update({"network": e["network"], "final": e["final"], "as played": e["as played"]}); h.pop("all amplified", None)
            h = {n: v for n, v in h.items() if v is not None}
        rep[k] = {"games": meta["games"], "positions": meta["positions"], "held_out": f2["n_held"], "by_phase": phase_kept, "net": k in net_used,
                  "recent": bool(f2.get("recent")), "era": meta.get("era"), "fast_share": meta.get("fast_share"), **adj,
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
    elif mode == "netpart":    # in the network view
        cfg = json.load(open(sys.argv[2]))
        json.dump(net_part(cfg["order"]), open(f"{R}/net.json", "w"))
    elif mode == "combine":
        cfg = json.load(open(sys.argv[2]))                 # {"order": [...], "labels": {...}, "names": {...}, "traits": [...]}
        out = combine(cfg["order"], cfg["labels"], cfg["names"], cfg["traits"])
        used = with_network(out, cfg["order"]) if "--network" in sys.argv else set()
        os.makedirs(OUT, exist_ok=True)
        json.dump(out, open(f"{OUT}/styles.json", "w"), ensure_ascii=False, separators=(",", ":"))
        for k in cfg["order"]: shutil.copyfile(f"{DIR}/book-{k}.json", f"{OUT}/book-{k}.json")
        json.dump(report(cfg["order"], used), open(f"{DIR}/report.json", "w"), indent=1)
        if used: print(f"On the player network: {len(used)} of {len(cfg['order'])} players")
        for k in cfg["order"]: print(f"{k:11} {out[k]['games']:6} games  sharp {out[k]['sharp']:+.2f} | " + " | ".join(out[k]["facts"]))
