"""Chess AI0 with player training, on this Mac.

Serves the app from AI0/web, with the trained styles, opening books and player network from backend/data/trained/
in place of the built-in ones, plus what the app's Player training panel uses:
  GET  /api/status    the game base, the last training, the player network and the job running now
  POST /api/refresh   fetch new games into the game base (gamebase.py)
  POST /api/train     retrain the players from it (train.py)
  POST /api/network   make the player network again, then retrain the players (train.py network; about two hours)
  POST /api/stop      stop the job running now
One job runs at a time. It listens on 127.0.0.1 only, and answers only pages it served itself.

Usage: python3 backend/server.py [--port 8765] [--open]
"""
import argparse, collections, http.server, json, os, re, signal, subprocess, sys, threading, time, traceback
from urllib.parse import urlsplit

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gamebase, train  # noqa: E402

WEB = os.path.join(os.path.dirname(HERE), "AI0", "web")
TRAINED_FILE = re.compile(r"^/(styles\.json|book-[a-z]+\.json|players\.onnx)$")


class Job:
    """One refresh or training run, in its own thread, with its progress and the last lines it logged."""
    def __init__(self, kind, fn):
        self.kind, self.fn, self.state, self.stage, self.done, self.total = kind, fn, "running", "Starting", 0, 0
        self.lines, self.started, self.ended, self.error, self.result = collections.deque(maxlen=60), time.time(), None, None, None
        self.cancel, self.runner = threading.Event(), None
        threading.Thread(target=self.run, daemon=True).start()

    def log(self, line):
        self.lines.append(line); print(f"  {self.kind}: {line}", flush=True)

    def progress(self, done, total, what):
        self.done, self.total, self.stage = done, total, what

    def run(self):
        try:
            self.result = self.fn(self)
            self.state = "done"
        except (gamebase.Cancelled, train.Cancelled):
            self.state = "stopped"
        except Exception as e:
            self.state, self.error = "failed", str(e); traceback.print_exc()
        self.ended = time.time()

    def stop(self):
        self.cancel.set()
        if self.runner: self.runner.stop()

    def view(self):
        return {"kind": self.kind, "state": self.state, "stage": self.stage, "done": self.done, "total": self.total,
                "lines": list(self.lines)[-8:], "started": self.started, "ended": self.ended, "error": self.error, "result": self.result}


JOB, LOCK = None, threading.Lock()


def refresh_job(job):
    return gamebase.refresh(log=job.log, progress=job.progress, cancelled=job.cancel.is_set)


def train_job(job, network=False):
    job.runner = train.Runner(job.log, job.cancel.is_set)
    rep = train.train(log=job.log, progress=job.progress, cancelled=job.cancel.is_set, runner=job.runner, network=network)
    return {"players": len(rep)}


def status():
    return {"gamebase": gamebase.stats(), "training": train.report(), "network": train.net_state(), "job": JOB.view() if JOB else None,
            "serving": "trained" if os.path.exists(os.path.join(train.TRAINED, "styles.json")) else "built-in"}


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=WEB, **k)

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")   # always check for newer files, such as freshly trained styles
        super().end_headers()

    def translate_path(self, path):
        m = TRAINED_FILE.match(urlsplit(path).path)
        if m and os.path.exists(os.path.join(train.TRAINED, m.group(1))): return os.path.join(train.TRAINED, m.group(1))
        return super().translate_path(path)

    def ours(self):
        """Only this server's own pages: the right host (not another name pointing here), and for actions, a header
        other websites cannot send without asking first."""
        port = self.server.server_address[1]
        return self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}")

    def reply(self, code, data):
        body = json.dumps(data).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(body)))
        self.end_headers(); self.wfile.write(body)

    def do_GET(self):
        if not self.ours(): return self.send_error(403)
        if urlsplit(self.path).path == "/api/status":
            try: return self.reply(200, status())
            except Exception as e: return self.reply(500, {"error": str(e)})
        if self.path.startswith("/api/"): return self.reply(404, {"error": "not found"})
        return super().do_GET()

    def do_POST(self):
        global JOB
        if not self.ours() or self.headers.get("X-Chess-Ai0") != "1": return self.send_error(403)
        path = urlsplit(self.path).path
        with LOCK:
            if path == "/api/stop":
                if JOB and JOB.state == "running": JOB.stop()
                return self.reply(200, {"ok": True})
            if path not in ("/api/refresh", "/api/train", "/api/network"): return self.reply(404, {"error": "not found"})
            if JOB and JOB.state == "running": return self.reply(409, {"error": f"Busy: {JOB.kind} is running"})
            if path == "/api/network" and not train.net_state()["gpu"]: return self.reply(400, {"error": "The player network needs a Mac with Apple silicon"})
            JOB = (Job("refresh", refresh_job) if path == "/api/refresh" else Job("train", train_job) if path == "/api/train"
                   else Job("network", lambda job: train_job(job, network=True)))
        return self.reply(202, JOB.view())


def shut_down(*_):
    """Stops a running refresh or training (and the programs it started), then the server."""
    if JOB and JOB.state == "running":
        JOB.stop(); time.sleep(1)
    os._exit(0)


def watch_parent(pid):
    """The Mac app starts the server with --parent: when the app is gone, so is the server."""
    while True:
        time.sleep(2)
        if os.getppid() != pid: shut_down()


def main():
    ap = argparse.ArgumentParser(description="Chess AI0 with player training, on this Mac")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--open", action="store_true", help="open the app in your browser")
    ap.add_argument("--parent", type=int, help="stop when this process (the Mac app) ends")
    a = ap.parse_args()
    signal.signal(signal.SIGTERM, shut_down)
    if a.parent: threading.Thread(target=watch_parent, args=(a.parent,), daemon=True).start()
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", a.port), Handler)
    url = f"http://127.0.0.1:{a.port}/"
    print(f"Chess AI0 with player training: {url}  (Ctrl-C to stop)", flush=True)
    if a.open: subprocess.run(["open", url])
    try: srv.serve_forever()
    except KeyboardInterrupt: pass
    finally:
        if JOB and JOB.state == "running": JOB.stop()


if __name__ == "__main__":
    main()
