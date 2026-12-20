"""Player training: rebuilds each famous player's style and opening book from the game base, so their bots play more
like them, and measures how like them each bot is on games it never trained on.

It runs the steps in tools/styles (see its README) on backend/data/games.sqlite:
  1. Each player's games, from the game base.
  2. Maia-3's view of up to 50,000 of their positions, and every legal move described by the app's own style.js.
     Only for players whose games (or this code) changed since the last training: this is the slow part.
  3. Their opening book.
  4. Their style: what they do differently from the other players, over the whole game, and then separately in the
     opening, middlegame and endgame, with small changes for fast chess and classical games and for when they are behind
     or ahead. Each of these is kept only for players where it predicts the moves they really played (in held-out
     positions) better. For players still active, recent games count more; for the legends, their best years.
  5. Once the player network is made (`network` below): each changed player's code for it, its view of their positions,
     and their style learned again on top of it. Each player plays on it where it predicts their moves better.
The result goes to backend/data/trained/ (styles.json, book-<key>.json, report.json, and players.onnx with the player
network). The server hands those to the app in place of the built-in ones. Nothing in AI0/web changes unless you
run `publish`.

Usage:  python3 backend/train.py            train (the players whose games changed, and everyone's style)
        python3 backend/train.py all        train everyone from scratch
        python3 backend/train.py network    make the player network again from Maia-3 (about two hours on an Apple GPU;
                                            the first time also adds PyTorch, about 400 MB), then train
        python3 backend/train.py publish    copy the trained styles and books into AI0/web for the app and site
Needs Python 3.10 or later; the first run makes backend/.venv with the packages in requirements.txt. The JavaScript
steps run in jsc, the JavaScript engine built into macOS.
"""
import concurrent.futures, glob, hashlib, json, math, os, re, shutil, subprocess, sys, threading, time
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import gamebase  # noqa: E402

STY = os.path.join(ROOT, "tools", "styles")
WEB = os.path.join(ROOT, "AI0", "web")
DATA = os.path.join(HERE, "data")
WORK = os.path.join(DATA, "work")
TRAINED = os.path.join(DATA, "trained")
VENV = os.path.join(HERE, ".venv")
PY = os.path.join(VENV, "bin", "python")
JSC = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc"
JOBS = max(1, min(4, (os.cpu_count() or 2) // 2))
# The player network (tools/styles/net.py): Maia-3 retrained on the players' games, with a code for each player.
NET_DIR = os.path.join(WORK, "net")
NET_REQ = os.path.join(HERE, "requirements-net.txt")
MIN_GAMES = 20
# A change to any of these means every player's positions are described again.
STAGE1 = [os.path.join(STY, f) for f in ("extract.py", "peaks.tsv", "features.mjs", "book.mjs", "jsrt.mjs")] + [os.path.join(WEB, f) for f in ("style.js", "moves.json")]


class Cancelled(Exception):
    pass


def digest(paths):
    h = hashlib.sha1()
    for p in paths: h.update(open(p, "rb").read())
    return h.hexdigest()


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class Runner:
    """Runs the steps' programs, sends their output to log, and can stop them all."""
    def __init__(self, log, cancelled):
        self.log, self.cancelled, self.procs, self.lock, self.stopped = log, cancelled, set(), threading.Lock(), False

    def run(self, cmd, env=None):
        if self.cancelled() or self.stopped: raise Cancelled()
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env={**os.environ, **(env or {})}, cwd=STY)
        with self.lock: self.procs.add(p)
        tail = []
        for line in p.stdout:
            line = line.rstrip()
            if not line or " while parsing <Game at " in line: continue   # python-chess on a damaged game, which extract.py skips and counts
            self.log(line); tail = (tail + [line])[-5:]
        code = p.wait()
        with self.lock: self.procs.discard(p)
        if self.cancelled() or self.stopped: raise Cancelled()
        if code: raise RuntimeError(f"{os.path.basename(cmd[2])} failed ({code}): " + " | ".join(tail[-2:]))   # cmd[2]: the script, or pip/venv

    def stop(self):
        self.stopped = True
        with self.lock:
            for p in self.procs: p.kill()

    def each(self, keys, make, what, tick):
        """Runs make(key) for each key, JOBS at a time; the first failure stops the rest."""
        with concurrent.futures.ThreadPoolExecutor(JOBS) as pool:
            futs = {pool.submit(self.run, *make(k)): k for k in keys}
            try:
                for f in concurrent.futures.as_completed(futs):
                    f.result(); tick(f"{what}: {futs[f]}")
            except BaseException:
                self.stop(); raise


def setup(log, runner):
    """Makes backend/.venv with the training packages, the first time (or when requirements.txt changes)."""
    req = os.path.join(HERE, "requirements.txt")
    mark, want = os.path.join(VENV, "installed.txt"), open(req).read()
    if os.path.exists(PY) and os.path.exists(mark) and open(mark).read() == want: return
    log("Setting up the training tools (first time only): Python packages for chess, Maia-3 and fitting styles.")
    if not os.path.exists(PY): runner.run([sys.executable, "-m", "venv", VENV])
    runner.run([PY, "-m", "pip", "install", "--disable-pip-version-check", "-q", "-r", req])
    open(mark, "w").write(want)


def setup_net(log, runner):
    """Adds PyTorch and ONNX to backend/.venv for the player network, the first time."""
    mark, want = os.path.join(VENV, "installed-net.txt"), open(NET_REQ).read()
    if os.path.exists(mark) and open(mark).read() == want: return
    log("Adding PyTorch for the player network (first time only, about 400 MB)")
    runner.run([PY, "-m", "pip", "install", "--disable-pip-version-check", "-q", "-r", NET_REQ])
    open(mark, "w").write(want)


def net_state():
    """The player network: whether it was made, when, and whether this Mac can retrain it (an Apple GPU)."""
    pt, info = os.path.join(NET_DIR, "players.pt"), os.path.join(NET_DIR, "codes.json")
    made = os.path.exists(pt) and os.path.exists(info)
    return {"made": made, "trained": json.load(open(info)).get("_trained") if made else None,
            "gpu": sys.platform == "darwin" and os.uname().machine == "arm64"}


def scored(k):
    """Whether the player network has scored this player's positions (net.py score)."""
    try:
        with open(os.path.join(WORK, f"{k}.pos.jsonl")) as f: return '"logpn"' in f.readline()
    except OSError: return False


def train(log=print, progress=lambda done, total, what: None, cancelled=lambda: False, everyone=False, runner=None, network=False):
    with gamebase.only_one("training"), gamebase.awake():
        try:
            return _train(log, progress, cancelled, everyone, runner or Runner(log, cancelled), network)
        finally:   # every legal move described: about 300 MB a player, made again by each training
            for f in glob.glob(os.path.join(WORK, "*.X.bin")) + glob.glob(os.path.join(WORK, "*.Xn.bin")): os.remove(f)


def _train(log, progress, cancelled, everyone, runner, network=False):
    if not os.path.exists(JSC): raise RuntimeError("jsc, the JavaScript engine built into macOS, was not found")
    progress(0, 1, "Setting up")
    setup(log, runner)
    P = gamebase.players(); keys = list(P)
    os.makedirs(os.path.join(WORK, "pgn"), exist_ok=True)
    state_file = os.path.join(WORK, "state.json")
    state = json.load(open(state_file)) if os.path.exists(state_file) and not everyone else {}
    code = digest(STAGE1)
    progress(0, 1, "Reading the game base")
    prints, counts, few = {}, {}, []
    for k in keys:
        prints[k], counts[k] = gamebase.export(k, os.path.join(WORK, "pgn", f"{k}.pgn"))
        if counts[k] < MIN_GAMES: few.append(P[k]["label"])
    if few: raise RuntimeError(f"Not enough games yet for {', '.join(few)}: refresh the game base first")
    old = state.get("players", {})
    changed = [k for k in keys if state.get("code") != code or old.get(k) != prints[k]
               or not all(os.path.exists(os.path.join(WORK, f"{k}{x}")) for x in (".pos.jsonl", ".book.json", ".meta.json", ".tok.npz"))]
    log(f"Training {len(keys)} players; reading positions again for {len(changed)}: " + (", ".join(P[k]["label"] for k in changed) or "none"))
    use_net = network or net_state()["made"]
    total = 3 * len(changed) + 5 * len(keys) + 4 + (5 * len(keys) + 6 if use_net else 0)
    done = 0

    def tick(what):
        nonlocal done
        done += 1; progress(done, total, what)

    env = {"STYLE_DATA": WORK}
    js = lambda script, *args: [JSC, "-m", os.path.join(STY, script), "--", *args]
    fit = lambda *args: [PY, "-u", os.path.join(STY, "fit.py"), *args]
    # Positions are re-read for changed players, so their old weights must not count until they are fitted again.
    for k in changed:
        for x in (".fit.json", ".fit2.json", ".fit3.json", ".fit4.json", ".fit5.json"):
            if os.path.exists(os.path.join(WORK, k + x)): os.remove(os.path.join(WORK, k + x))
    runner.each(changed, lambda k: ([PY, "-u", os.path.join(STY, "extract.py"), k, os.path.join(WORK, "pgn", f"{k}.pgn"), P[k]["pattern"].pattern], env), "Maia-3 positions", tick)
    runner.each(changed, lambda k: (js("book.mjs", k, WORK), env), "Opening book", tick)
    # The slow part is done and kept: if a later step fails or is stopped, the next training starts after it.
    kept = {k: v for k, v in old.items() if k in keys} if state.get("code") == code else {}
    json.dump({"code": code, "players": {**kept, **{k: prints[k] for k in changed}}}, open(state_file, "w"))
    # The player network: made again from Maia-3 when asked, else each changed player's code for it; then its view of the
    # positions of every player it hasn't scored yet. Without PyTorch (or if this fails) the styles stay on plain Maia-3.
    net = lambda *args: [PY, "-u", os.path.join(STY, "net.py"), *args]
    if use_net:
        try:
            setup_net(log, runner)
            if network:
                for f in glob.glob(os.path.join(NET_DIR, "*.fit*.json")): os.remove(f)
                runner.run(net("network", *keys), env); tick("Player network")
                runner.run(net("export", os.path.join(NET_DIR, "players.onnx")), env)
            else: tick("Player network")
            if not os.path.exists(os.path.join(NET_DIR, "players.onnx")): runner.run(net("export", os.path.join(NET_DIR, "players.onnx")), env)
            codes = json.load(open(os.path.join(NET_DIR, "codes.json")))
            need = [] if network else [k for k in keys if k in changed or k not in codes]   # a new network made them all
            if need: runner.run(net("codes", *need), env)
            tick("Player codes")
            rescore = [k for k in keys if network or k in need or not scored(k)]
            for k in rescore:
                for x in (".fit.json", ".fit2.json", ".fit3.json", ".fit4.json", ".fit5.json"):
                    if os.path.exists(os.path.join(NET_DIR, k + x)): os.remove(os.path.join(NET_DIR, k + x))
            if rescore: runner.run(net("score", *rescore), env)
            tick("Network's view")
        except Cancelled: raise
        except Exception as e:
            log(f"The player network was skipped this time ({e}); the styles stay on plain Maia-3.")
            use_net = False
    # Every legal move described: seconds a player, so made again by each training rather than kept.
    runner.each(keys, lambda k: (js("features.mjs", k, WORK), env), "Describing moves", tick)
    runner.each(changed, lambda k: (fit("one", k), env), "First pass", tick)
    # The players who were not re-read keep their first pass from before.
    runner.each([k for k in keys if not os.path.exists(os.path.join(WORK, f"{k}.fit.json"))], lambda k: (fit("one", k), env), "First pass", lambda w: None)
    for f in glob.glob(os.path.join(WORK, "*.fit.json")):
        if os.path.basename(f)[:-len(".fit.json")] not in keys: os.remove(f)
    runner.run(fit("base"), env); tick("Shared style")
    runner.each(keys, lambda k: (fit("two", k), env), "Own style", tick)
    runner.each(keys, lambda k: (fit("three", k), env), "Style by phase", tick)
    runner.each(keys, lambda k: (fit("adjust", k), env), "Clock and situation", tick)
    runner.run(fit("basep"), env); tick("Shared style by phase")
    runner.run(js("config.mjs", WORK), env); tick("Writing")   # the trait names, which the check below needs
    runner.each(keys, lambda k: (fit("held", k), env), "Checking", tick)
    # The same steps on top of the player network, for players whose positions it scored (all of them, normally).
    use_net = use_net and all(scored(k) for k in keys)
    if use_net:
        envn = {**env, "STYLE_VIEW": "net"}
        runner.each([k for k in keys if not os.path.exists(os.path.join(NET_DIR, f"{k}.fit.json"))], lambda k: (fit("one", k), envn), "On the network: first pass", tick)
        for f in glob.glob(os.path.join(NET_DIR, "*.fit.json")):
            if os.path.basename(f)[:-len(".fit.json")] not in keys: os.remove(f)
        runner.run(fit("base"), envn); tick("On the network: shared style")
        runner.each(keys, lambda k: (fit("two", k), envn), "On the network: own style", tick)
        runner.each(keys, lambda k: (fit("three", k), envn), "On the network: by phase", tick)
        runner.each(keys, lambda k: (fit("adjust", k), envn), "On the network: clock and situation", tick)
        runner.run(fit("basep"), envn); tick("On the network: shared style by phase")
        runner.each(keys, lambda k: (fit("held", k), envn), "On the network: checking", tick)
        runner.run(fit("netpart", os.path.join(WORK, "build.json")), envn); tick("On the network: writing")
    tmp = TRAINED + ".new"
    shutil.rmtree(tmp, ignore_errors=True)
    runner.run(fit("combine", os.path.join(WORK, "build.json"), *(["--network"] if use_net else [])), {**env, "STYLE_OUT": tmp}); tick("Writing")
    if use_net and os.path.exists(os.path.join(NET_DIR, "players.onnx")) and '"net":' in open(os.path.join(tmp, "styles.json")).read():
        shutil.copyfile(os.path.join(NET_DIR, "players.onnx"), os.path.join(tmp, "players.onnx"))
    # The report: how like them each bot is now, and what it was after the last training.
    rep = json.load(open(os.path.join(WORK, "report.json")))
    before = json.load(open(os.path.join(TRAINED, "report.json"))) if os.path.exists(os.path.join(TRAINED, "report.json")) else {}
    for k, r in rep.items():
        r["base_games"] = counts[k]
        prev = before.get("players", {}).get(k)
        if prev: r["previous"] = {"trained": before.get("trained"), "held": prev.get("held"), "base_games": prev.get("base_games"), "era": prev.get("era")}
    json.dump({"trained": now(), "players": rep, "network": net_state() if use_net else None}, open(os.path.join(tmp, "report.json"), "w"), indent=1)
    if cancelled(): raise Cancelled()
    old_dir = TRAINED + ".old"
    shutil.rmtree(old_dir, ignore_errors=True)
    if os.path.exists(TRAINED): os.rename(TRAINED, old_dir)
    os.rename(tmp, TRAINED)
    shutil.rmtree(old_dir, ignore_errors=True)
    json.dump({"code": code, "players": prints, "trained": now()}, open(state_file, "w"))
    progress(total, total, "Done")
    return rep


def report():
    path = os.path.join(TRAINED, "report.json")
    return json.load(open(path)) if os.path.exists(path) else None


def publish(log=print):
    """Copies the trained styles and books into AI0/web and bumps the offline cache version, so the Mac app (after
    build-mac.sh) and the website (after a push) play them too."""
    src = os.path.join(TRAINED, "styles.json")
    if not os.path.exists(src): raise RuntimeError("Nothing trained yet")
    files = [src] + sorted(glob.glob(os.path.join(TRAINED, "book-*.json"))) + glob.glob(os.path.join(TRAINED, "players.onnx"))
    for f in files: shutil.copyfile(f, os.path.join(WEB, os.path.basename(f)))
    sw = os.path.join(WEB, "sw.js"); s = open(sw).read()
    m = re.search(r"const VERSION = 'chess-ai0-(\d+)';", s)
    if m: s = s.replace(m.group(0), f"const VERSION = 'chess-ai0-{int(m.group(1)) + 1}';"); open(sw, "w").write(s)
    log(f"Copied {len(files)} files into AI0/web" + (f" and set the offline cache version to chess-ai0-{int(m.group(1)) + 1}" if m else ""))


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "train"
    if cmd == "publish": publish(); sys.exit()
    t0 = time.time()
    rep = train(progress=lambda d, t, w: print(f"[{d}/{t}] {w}", flush=True), everyone=cmd == "all", network=cmd == "network")
    for k, r in rep.items():
        h = r["held"]
        life = h.get("final") or h.get("by phase" if r["by_phase"] else "style")
        print(f"{k:11} {r['games']:6} games  chance given to their move: Maia alone {math.exp(h['maia']['ll']):.1%}, "
              f"authentic {math.exp(life['ll']):.1%}, amplified {math.exp(h['as played']['ll']):.1%}; "
              f"first choice theirs {h['maia']['top']:.1%} -> {life['top']:.1%}")
    print(f"Done in {(time.time() - t0) / 60:.0f} min")
