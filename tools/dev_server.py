"""Local dev server: serves the app and a fake sync backend that mimics apps-script/Code.gs.

    python tools/dev_server.py            # http://localhost:8000
    python tools/dev_server.py 8765

In the app: More -> Sync -> URL  http://localhost:8000/mock-sync   key  dev
Data goes to tools/.mock-sync.json (git-ignored). Delete that file (or POST {key:'dev', reset:true}) to start over.
"""
import json
import hashlib
import base64
import subprocess
import sys
import threading
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STORE = Path(__file__).resolve().parent / ".mock-sync.json"
KEY = "dev"
COLLECTIONS = ["templates", "days", "tasks", "recurring", "habits", "habitLog", "weeks"]
LOCK = threading.Lock()


def valid_envelope(envelope):
    if not isinstance(envelope, dict) or set(envelope) != {"version", "salt", "iv", "ciphertext"} or type(envelope["version"]) is not int or envelope["version"] != 1:
        return False
    try:
        salt, iv, ciphertext = (envelope[k] for k in ("salt", "iv", "ciphertext"))
        if not all(isinstance(s, str) for s in (salt, iv, ciphertext)) or len(ciphertext) > 10000000:
            return False
        return (len(salt) == 24 and len(iv) == 16 and len(ciphertext) >= 24
                and len(base64.b64decode(salt, validate=True)) == 16
                and len(base64.b64decode(iv, validate=True)) == 12
                and len(base64.b64decode(ciphertext, validate=True)) >= 16)
    except (ValueError, TypeError):
        return False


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
        if self.path in ("/shutdown", "/restart", "/server-status"):
            origin = self.headers.get("Origin")
            host = self.headers.get("Host")
            port = self.server.server_address[1]
            if (host not in (f"localhost:{port}", f"127.0.0.1:{port}")
                    or origin != f"http://{host}"
                    or self.headers.get("X-Planner-Shutdown") != "1"):
                self.send_error(403)
                return
            self.reply({"ok": True})
            if self.path != "/server-status":
                self.server.restart_requested = self.path == "/restart"
                threading.Thread(target=self.server.shutdown, daemon=True).start()
            return
        if self.path.split("?")[0] != "/mock-sync":
            self.send_error(404)
            return
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
        except ValueError:
            return self.reply({"ok": False, "error": "bad request"})
        if body.get("key") != KEY:
            return self.reply({"ok": False, "error": "unauthorized"})
        if body.get("action") and body["action"] not in ("encrypted-read", "encrypted-write"):  # reminders run in the real Apps Script only
            return self.reply({"ok": False, "error": "Reminders need the real Google Apps Script backend (the local mock only syncs)"})
        with LOCK:
            if body.get("reset"):  # dev only: start from an empty server
                STORE.unlink(missing_ok=True)
            doc = json.loads(STORE.read_text("utf-8")) if STORE.exists() else {"schema": 2}
            encrypted = doc.get("format") == "planner-encrypted-v1"
            action = body.get("action")
            if action in ("encrypted-read", "encrypted-write"):
                raw = STORE.read_text("utf-8") if STORE.exists() else json.dumps(doc)
                revision = base64.b64encode(hashlib.sha256(raw.encode("utf-8")).digest()).decode("ascii")
                if action == "encrypted-read":
                    return self.reply({"ok": True, "revision": revision, "encrypted": encrypted, "doc": doc})
                if body.get("expectedRevision") != revision:
                    return self.reply({"ok": False, "error": "conflict"})
                envelope = body.get("envelope")
                if not valid_envelope(envelope):
                    return self.reply({"ok": False, "error": "invalid encrypted snapshot"})
                raw = json.dumps({"format": "planner-encrypted-v1", "envelope": envelope})
                STORE.write_text(raw, "utf-8")
                revision = base64.b64encode(hashlib.sha256(raw.encode("utf-8")).digest()).decode("ascii")
                return self.reply({"ok": True, "revision": revision})
            if encrypted:
                return self.reply({"ok": False, "error": "encrypted sync requires an updated client"})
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
        if args and "mock-sync" in str(args[0]):
            sys.stderr.write("sync  " + (fmt % args) + "\n")


if __name__ == "__main__":
    args = sys.argv[1:]
    port = int(next((arg for arg in args if arg != "--open"), 8000))
    server = ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=str(ROOT)))
    print(f"Planner dev server on http://localhost:{port}  (mock sync: /mock-sync, key 'dev')")
    if "--open" in args:
        webbrowser.open(f"http://localhost:{port}")
    try:
        server.serve_forever()
    finally:
        server.server_close()
    if getattr(server, "restart_requested", False):
        subprocess.Popen([sys.executable, str(Path(__file__).resolve()), str(port)], cwd=str(ROOT))
