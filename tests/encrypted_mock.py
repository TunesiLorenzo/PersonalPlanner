"""Exercise the local mock without touching the planner's real mock data."""
import base64
import importlib.util
import json
import tempfile
import threading
import urllib.request
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path

root = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('dev_server', root / 'tools' / 'dev_server.py')
server_module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server_module)

with tempfile.TemporaryDirectory() as tmp:
    server_module.STORE = Path(tmp) / 'data.json'
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(server_module.Handler, directory=str(root)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}/mock-sync'

    def post(**body):
        request = urllib.request.Request(url, data=json.dumps({'key': 'dev', **body}).encode(), method='POST')
        with urllib.request.urlopen(request) as response:
            return json.load(response)

    try:
        post(changes={'tasks': {'a': {'title': 'Private', 'updatedAt': 1}}})
        first = post(action='encrypted-read')
        assert not first['encrypted'] and first['doc']['tasks']['a']['title'] == 'Private'
        b64 = lambda n: base64.b64encode(bytes(n)).decode()
        envelope = {'version': 1, 'salt': b64(16), 'iv': b64(12), 'ciphertext': b64(32)}
        assert post(action='encrypted-write', expectedRevision='stale', envelope=envelope)['error'] == 'conflict'
        assert post(action='encrypted-write', expectedRevision=first['revision'], envelope={**envelope, 'leak': 'private'})['error'] == 'invalid encrypted snapshot'
        saved = post(action='encrypted-write', expectedRevision=first['revision'], envelope=envelope)
        assert saved['ok'] and 'Private' not in server_module.STORE.read_text()
        assert post(changes={'tasks': {}})['error'] == 'encrypted sync requires an updated client'
        assert post(action='encrypted-write', expectedRevision=first['revision'], envelope=envelope)['error'] == 'conflict'
        assert post(action='encrypted-read')['revision'] == saved['revision']
        print('Local encrypted protocol tests passed')
    finally:
        server.shutdown()
        server.server_close()
