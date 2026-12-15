"""Local dev server: serves the app and a fake sync backend that mimics apps-script/Code.gs.

    python tools/dev_server.py            # http://localhost:8000
    python tools/dev_server.py 8765

In the app: More -> Sync -> URL  http://localhost:8000/mock-sync   key  dev
Data goes to tools/.mock-sync.json (git-ignored). Delete that file (or POST {key:'dev', reset:true}) to start over.
"""
import json
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STORE = Path(__file__).resolve().parent / ".mock-sync.json"
KEY = "dev"
COLLECTIONS = ["templates", "days", "tasks", "recurring", "habits", "habitLog", "weeks"]
LOCK = threading.Lock()


def newer(a, b):
    if not a:
        return b
    if not b:
        return a
    return b if (b.get("updatedAt") or 0) > (a.get("updatedAt") or 0) else a


def merge(doc, changes):
    out = {"schema": max(doc.get("schema") or 1, changes.get("schema") or 1)}
    settings = newer(doc.get("settings"), changes.get("settings"))
    if settings:
        out["settings"] = settings
    for c in COLLECTIONS:
        merged = dict(doc.get(c) or {})
        for rid, rec in (changes.get(c) or {}).items():
            if isinstance(rec, dict):
                merged[rid] = newer(merged.get(rid), rec)
        out[c] = merged
    return out


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        if self.path.split("?")[0] != "/mock-sync":
            self.send_error(404)
            return
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
        except ValueError:
            return self.reply({"ok": False, "error": "bad request"})
        if body.get("key") != KEY:
            return self.reply({"ok": False, "error": "unauthorized"})
        if body.get("action"):  # reminders run in the real Apps Script only
            return self.reply({"ok": False, "error": "Reminders need the real Google Apps Script backend (the local mock only syncs)"})
        with LOCK:
            if body.get("reset"):  # dev only: start from an empty server
                STORE.unlink(missing_ok=True)
            doc = json.loads(STORE.read_text("utf-8")) if STORE.exists() else {"schema": 2}
            changes = body.get("changes")
            if isinstance(changes, dict) and any(k != "schema" and v for k, v in changes.items()):
                doc = merge(doc, changes)
                STORE.write_text(json.dumps(doc), "utf-8")
        self.reply({"ok": True, "doc": doc})

    def do_GET(self):
        if self.path.split("?")[0] == "/mock-sync":
            return self.reply({"ok": True, "app": "planner-sync", "version": 1})
        super().do_GET()

    def reply(self, obj):
        data = json.dumps(obj).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, fmt, *args):
        if "mock-sync" in (args[0] if args else ""):
            sys.stderr.write("sync  " + (fmt % args) + "\n")


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    server = ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=str(ROOT)))
    print(f"Planner dev server on http://localhost:{port}  (mock sync: /mock-sync, key 'dev')")
    server.serve_forever()
