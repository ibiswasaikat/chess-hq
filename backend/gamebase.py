"""The game base: every famous player's real games, in one SQLite file (backend/data/games.sqlite).

Refreshing it fetches only what is new:
  - PGN Mentor: each player's file (pgnmentor.com/players/<file>.zip), downloaded again only when it has changed.
  - The Lichess broadcast database (CC0): one file per month of top events, downloaded once per month, for the players
    who still play, found by FIDE ID. Months already read are downloaded again only for players added since (or whose
    FIDE ID or name pattern changed), so a new player gets their games from every month too.
The same game from both sources is kept once. Only standard chess is kept (no Chess960 or set-up positions).

Usage:  python3 backend/gamebase.py refresh      fetch what is new
        python3 backend/gamebase.py stats        games per player
Needs only Python 3.14 or later (for compression.zstd) and curl, both on macOS.
"""
import contextlib, fcntl, hashlib, io, os, re, sqlite3, subprocess, sys, tempfile, time, zipfile, zlib
from datetime import date, datetime, timezone
try:
    import compression.zstd as zstd   # Python 3.14 and later
except ImportError:
    zstd = None

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(HERE, "data")
DB = os.path.join(DATA, "games.sqlite")
LICHESS_FROM = "2021-01"   # the first month read from the Lichess broadcast database
PGNMENTOR = "https://www.pgnmentor.com/players/{}.zip"
LICHESS = "https://database.lichess.org/broadcast/lichess_db_broadcast_{}.pgn.zst"
TAG = re.compile(r'^\[(\w+)\s+"(.*)"\]\s*$')
MIN_PLIES = 10


class Cancelled(Exception):
    pass


@contextlib.contextmanager
def only_one(name):
    """Holds a lock so that only one refresh (or one training) runs at a time, from the app or the command line."""
    os.makedirs(DATA, exist_ok=True)
    with open(os.path.join(DATA, f".{name}.lock"), "w") as fh:
        try: fcntl.flock(fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError: raise RuntimeError(f"Another {name} is already running") from None
        yield


def players():
    """{key: {label, pattern (compiled), zip, fide, lichess_name (compiled or None)}} from the two lists."""
    out = {}
    for line in open(os.path.join(ROOT, "tools", "styles", "players.tsv"), encoding="utf-8"):
        if line.startswith("#") or not line.strip(): continue
        key, _, pattern, label = line.rstrip("\n").split("\t")
        out[key] = {"label": label, "pattern": re.compile(pattern, re.I)}
    for line in open(os.path.join(HERE, "sources.tsv"), encoding="utf-8"):
        if line.startswith("#") or not line.strip(): continue
        key, zipname, fide, name = line.rstrip("\n").split("\t")
        if key not in out: raise ValueError(f"{key} is in sources.tsv but not in tools/styles/players.tsv")
        out[key].update(zip=None if zipname == "-" else zipname, fide=None if fide == "-" else fide,
                        lichess_name=None if name == "-" else re.compile(name, re.I))
    missing = [k for k, p in out.items() if "zip" not in p]
    if missing: raise ValueError(f"no sources for {', '.join(missing)} in backend/sources.tsv")
    return out


def connect():
    os.makedirs(DATA, exist_ok=True)
    db = sqlite3.connect(DB, timeout=30)
    try: db.execute("PRAGMA journal_mode=WAL")   # the status page can read while a refresh writes; set once, kept in the file
    except sqlite3.OperationalError: pass       # busy right now: it is set next time
    db.executescript("""
      CREATE TABLE IF NOT EXISTS games (sig TEXT PRIMARY KEY, player TEXT NOT NULL, color TEXT NOT NULL, date TEXT,
        white TEXT, black TEXT, event TEXT, result TEXT, source TEXT NOT NULL, pgn TEXT NOT NULL, added TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS games_player ON games(player);
      CREATE TABLE IF NOT EXISTS fetched (source TEXT PRIMARY KEY, etag TEXT, modified TEXT, at TEXT, games INTEGER);
      CREATE TABLE IF NOT EXISTS info (k TEXT PRIMARY KEY, v TEXT);""")
    return db


# ---------- reading PGN ----------
def split_games(lines):
    """Yields (tags, movetext) for each game in a stream of PGN lines."""
    tags, body = {}, []
    for line in lines:
        m = TAG.match(line)
        if m and body:
            yield tags, " ".join(body)
            tags, body = {}, []
        if m: tags[m.group(1)] = m.group(2)
        elif line.strip() and tags: body.append(line.strip())
    if tags and body: yield tags, " ".join(body)


def clean(body):
    """The movetext without comments, variations or annotation glyphs."""
    t = re.sub(r"\{[^}]*\}", " ", body)
    while "(" in t:
        u = re.sub(r"\([^()]*\)", " ", t)
        if u == t: break
        t = u
    return re.sub(r"\$\d+|;[^\n]*", " ", t)


def sans(text):
    """The moves alone, in SAN without check marks or !?, for recognising the same game from two sources."""
    t = re.sub(r"\d+\.(\.\.)?", " ", text)
    return [re.sub(r"[+#!?]", "", x) for x in t.split() if x not in ("1-0", "0-1", "1/2-1/2", "*")]


def keepable(tags, moves):
    return "FEN" not in tags and tags.get("Variant", "Standard") in ("Standard", "") and len(moves) >= MIN_PLIES


def store(db, key, color, tags, text, moves, source):
    """Adds one game for one player; returns 1 if it was new."""
    year = tags.get("Date", "")[:4]
    sig = hashlib.sha1(f"{key}|{color}|{year}|{' '.join(moves)}".encode()).hexdigest()
    head = "".join(f'[{k} "{v}"]\n' for k, v in tags.items() if k in ("Event", "Site", "Date", "Round", "White", "Black", "Result", "WhiteElo", "BlackElo", "ECO", "TimeControl"))
    pgn = f'{head}\n{" ".join(text.split())}\n'
    cur = db.execute("INSERT OR IGNORE INTO games VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                     (sig, key, color, tags.get("Date"), tags.get("White"), tags.get("Black"), tags.get("Event"),
                      tags.get("Result"), source, pgn, now()))
    return cur.rowcount


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# ---------- downloading ----------
class DownloadError(RuntimeError):
    def __init__(self, code, why):
        super().__init__(why); self.code = code


def curl_file(url, path, etag=None, modified=None, cancelled=lambda: False):
    """Downloads url to path unless it is unchanged. Returns (status, etag, last-modified).
    A connection can get stuck on a slow route, so each attempt gets at most 5 minutes, and the next attempt carries on
    from where the last one stopped (-C -) over a fresh connection."""
    hdr = path + ".headers"
    cmd = ["curl", "-sS", "-L", "--fail", "--retry", "6", "--retry-delay", "2", "--max-time", "300", "--speed-limit", "1000",
           "--speed-time", "60", "-C", "-", "-o", path, "-D", hdr, "-w", "%{http_code}", url]
    if etag: cmd += ["-H", f"If-None-Match: {etag}"]
    elif modified: cmd += ["-H", f"If-Modified-Since: {modified}"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    while True:
        try:
            out, err = p.communicate(timeout=0.5); break
        except subprocess.TimeoutExpired:
            if cancelled(): p.kill(); p.communicate(); raise Cancelled() from None
    code = int(out.strip()[-3:] or 0)
    if p.returncode and code != 304: raise DownloadError(code, err.strip().splitlines()[-1].removeprefix("curl: ") if err.strip() else "download failed")
    heads = {}
    if os.path.exists(hdr):
        for line in open(hdr, encoding="latin-1"):
            if ":" in line: k, v = line.split(":", 1); heads[k.strip().lower()] = v.strip()
        os.remove(hdr)
    return code, heads.get("etag"), heads.get("last-modified")


def months(first, last):
    y, m = map(int, first.split("-"))
    while (y, m) <= last:
        yield f"{y:04d}-{m:02d}"
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


# ---------- refresh ----------
@contextlib.contextmanager
def awake():
    """Keeps the Mac from going to sleep by itself while a long job runs (closing the lid still sleeps it). A sleeping
    Mac stalls downloads and training."""
    try: p = subprocess.Popen(["caffeinate", "-i", "-w", str(os.getpid())])
    except OSError: p = None
    try: yield
    finally:
        if p: p.terminate()


def refresh(log=print, progress=lambda done, total, what: None, cancelled=lambda: False):
    """Fetches what is new from every source. Returns {"new": {player: new games}, "failed": [sources]}: a source
    that could not be read this time is skipped, and tried again by the next refresh."""
    with only_one("refresh"), awake():
        return _refresh(log, progress, cancelled)


def lichess_ids(P):
    """{key: a short tag of how that player is found in the Lichess files (FIDE ID and name pattern)}. Each month's row
    in `fetched` keeps the tags it was read for, in its etag column, so the month is read again for anyone missing."""
    out = {}
    for k, p in P.items():
        if p["fide"] or p["lichess_name"]:
            how = f"{p['fide'] or ''}|{p['lichess_name'].pattern if p['lichess_name'] else ''}"
            out[k] = f"{k}:{hashlib.sha1(how.encode()).hexdigest()[:8]}"
    return out


def lichess_todo(db, P, last):
    """[(month, players to read it for, tags it was read for already, games found in it so far)]."""
    ids = lichess_ids(P)
    rows = {s.removeprefix("lichess:"): (tags, n or 0) for s, tags, n in db.execute("SELECT source, etag, games FROM fetched WHERE source LIKE 'lichess:%'")}
    # Months read before the tags were kept count as read for everyone who already has games from Lichess.
    old = {ids[k] for (k,) in db.execute("SELECT DISTINCT player FROM games WHERE source = 'lichess'") if k in ids}
    todo = []
    for m in months(LICHESS_FROM, last):
        if m not in rows: todo.append((m, set(ids), set(), 0)); continue
        tags, n = rows[m]
        done = set(tags.split()) if tags else old
        need = {k for k, t in ids.items() if t not in done}
        if need: todo.append((m, need, done, n))
    return todo, ids


def _refresh(log, progress, cancelled):
    P, db, added, failed = players(), connect(), {}, []
    today = date.today()
    last = (today.year, today.month - 1) if today.month > 1 else (today.year - 1, 12)   # the last complete month
    todo_months, ids = lichess_todo(db, P, last)
    zips = [(k, p) for k, p in P.items() if p["zip"]]
    total, done = len(zips) + len(todo_months), 0

    def step(what):
        nonlocal done
        if cancelled(): raise Cancelled()
        progress(done, total, what); done += 1

    with tempfile.TemporaryDirectory() as tmp:
        for key, p in zips:
            step(f"PGN Mentor: {p['label']}")
            src = f"pgnmentor:{p['zip']}"
            row = db.execute("SELECT etag, modified FROM fetched WHERE source = ?", (src,)).fetchone()
            path = os.path.join(tmp, p["zip"] + ".zip")
            try:
                code, etag, modified = curl_file(PGNMENTOR.format(p["zip"]), path, *(row or (None, None)), cancelled=cancelled)
            except DownloadError as e:
                log(f"{p['label']}: PGN Mentor download failed, skipped this time ({e})"); failed.append(f"PGN Mentor {p['label']}"); continue
            if code == 304:
                log(f"{p['label']}: PGN Mentor file unchanged"); continue
            n = 0
            try:
                with zipfile.ZipFile(path) as z:
                    for name in z.namelist():
                        if not name.lower().endswith(".pgn"): continue
                        with z.open(name) as fh:
                            for tags, body in split_games(io.TextIOWrapper(fh, encoding="latin-1")):
                                text = clean(body); moves = sans(text)
                                if not keepable(tags, moves): continue
                                w, b = tags.get("White", ""), tags.get("Black", "")
                                rx = p["pattern"]
                                color = "White" if rx.search(w) and not rx.search(b) else "Black" if rx.search(b) and not rx.search(w) else None
                                if color: n += store(db, key, color, tags, text, moves, "pgnmentor")
            except (zipfile.BadZipFile, EOFError, zlib.error) as e:
                db.rollback(); log(f"{p['label']}: PGN Mentor file was damaged, skipped this time ({e})"); failed.append(f"PGN Mentor {p['label']}"); continue
            finally:
                if os.path.exists(path): os.remove(path)
            db.execute("INSERT OR REPLACE INTO fetched VALUES (?,?,?,?,?)", (src, etag, modified, now(), n))
            db.commit(); added[key] = added.get(key, 0) + n
            log(f"{p['label']}: {n} new games from PGN Mentor")

        for m, need, done_before, found_before in todo_months:
            again = bool(done_before)
            step(f"Lichess broadcasts, {m}" + (f", for {len(need)} new player{'s' * (len(need) > 1)}" if again else ""))
            by_fide = {P[k]["fide"]: k for k in need if P[k]["fide"]}
            by_name = [(k, P[k]["lichess_name"]) for k in need if P[k]["lichess_name"]]
            if zstd is None: raise RuntimeError("Reading the Lichess files needs Python 3.14 or later")
            path = os.path.join(tmp, f"lichess-{m}.pgn.zst")
            try:
                curl_file(LICHESS.format(m), path, cancelled=cancelled)
            except DownloadError as e:
                if e.code == 404: log(f"Lichess {m}: not published yet"); continue
                log(f"Lichess {m}: download failed, skipped this time ({e})"); failed.append(f"Lichess {m}"); continue
            got = {}
            try:
                with zstd.ZstdFile(path) as zf:
                    for i, (tags, body) in enumerate(split_games(io.TextIOWrapper(zf, encoding="utf-8", errors="replace"))):
                        if i % 2000 == 0 and cancelled(): db.rollback(); raise Cancelled()
                        hits = []
                        for side in ("White", "Black"):
                            f = tags.get(side + "FideId", "")
                            if f in by_fide: hits.append((by_fide[f], side))
                            elif not f:
                                hits += [(k, side) for k, rx in by_name if rx.search(tags.get(side, ""))]
                        if not hits: continue
                        t = clean(body); moves = sans(t)
                        if not keepable(tags, moves): continue
                        for key, side in hits:
                            got[key] = got.get(key, 0) + store(db, key, side, tags, t, moves, "lichess")
            except (zstd.ZstdError, EOFError) as e:   # a damaged or cut-off file: none of it is kept, and the month is read again next time
                db.rollback(); log(f"Lichess {m}: the file was incomplete, skipped this time ({e})"); failed.append(f"Lichess {m}"); continue
            finally:
                if os.path.exists(path): os.remove(path)
            tags = " ".join(sorted(done_before | {ids[k] for k in need}))
            db.execute("INSERT OR REPLACE INTO fetched VALUES (?,?,?,?,?)", (f"lichess:{m}", tags, None, now(), found_before + sum(got.values())))
            db.commit()
            for k, n in got.items(): added[k] = added.get(k, 0) + n
            log(f"Lichess {m}: " + (", ".join(f"{P[k]['label']} {n}" for k, n in got.items() if n) or "no new games"))
    if failed: log(f"Could not read {len(failed)} source(s) this time: {', '.join(failed)}. Refresh again later to fetch them.")
    progress(total, total, "Done")
    db.execute("INSERT OR REPLACE INTO info VALUES ('refreshed', ?)", (now(),)); db.commit()
    return {"new": added, "failed": failed}


def stats():
    """{players: {key: {games, pgnmentor, lichess, newest}}, total, refreshed}"""
    db = connect(); P = players(); out = {}
    for key in P:
        out[key] = {"games": 0, "pgnmentor": 0, "lichess": 0, "newest": None}
    # Only real dates count for "newest": some files have "????.??.??" or mangled bytes there.
    for key, source, n, newest in db.execute("SELECT player, source, COUNT(*), MAX(CASE WHEN date GLOB '[12][0-9][0-9][0-9]*' THEN date END) FROM games GROUP BY player, source"):
        if key not in out: continue
        out[key][source] = n; out[key]["games"] += n
        if newest and (not out[key]["newest"] or newest > out[key]["newest"]): out[key]["newest"] = newest
    r = db.execute("SELECT v FROM info WHERE k = 'refreshed'").fetchone()
    return {"players": out, "total": sum(p["games"] for p in out.values()), "refreshed": r[0] if r else None}


def export(key, path):
    """Writes one player's games to a PGN file for training, each tagged with the side they played ([Me "White"]).
    Returns a fingerprint of the games, so training can tell whether they changed."""
    db, h, n = connect(), hashlib.sha1(), 0
    with open(path, "w", encoding="utf-8") as out:
        for sig, color, pgn in db.execute("SELECT sig, color, pgn FROM games WHERE player = ? ORDER BY date, sig", (key,)):
            out.write(f'[Me "{color}"]\n{pgn}\n'); h.update(sig.encode()); n += 1
    return h.hexdigest(), n


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "stats"
    if cmd == "refresh":
        t0 = time.time()
        r = refresh(progress=lambda d, t, w: print(f"[{d + 1}/{t}] {w}", flush=True) if d < t else None)
        print(f"Done in {time.time() - t0:.0f}s: {sum(r['new'].values())} new games" + (f"; {len(r['failed'])} source(s) to try again" if r["failed"] else ""))
    s = stats()
    for k, p in s["players"].items():
        print(f"{k:11} {p['games']:6} games  (PGN Mentor {p['pgnmentor']}, Lichess {p['lichess']}), newest {p['newest']}")
    print(f"{s['total']} games in all; last refreshed {s['refreshed']}")
