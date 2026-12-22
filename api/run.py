"""Vercel Python function: POST /api/run with JSON inputs, returns engine results."""

import json
import os
import sys
import traceback
from http.server import BaseHTTPRequestHandler

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# Import lazily-guarded so a missing package shows up as a JSON error, not a crash page.
try:
    from ccr.web import run_scenario
    IMPORT_ERROR = None
except Exception:  # pragma: no cover - only hit on a broken deploy
    run_scenario = None
    IMPORT_ERROR = traceback.format_exc(limit=3)

MAX_BODY = 10_000


class handler(BaseHTTPRequestHandler):
    def _send(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _run(self, raw: dict) -> None:
        if IMPORT_ERROR:
            self._send(500, {"error": "engine failed to load", "detail": IMPORT_ERROR})
            return
        try:
            self._send(200, run_scenario(raw))
        except Exception as exc:  # report, don't crash the function
            self._send(500, {"error": str(exc), "detail": traceback.format_exc(limit=3)})

    def do_POST(self) -> None:
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY:
            self._send(413, {"error": "request too large"})
            return
        try:
            raw = json.loads(self.rfile.read(length) or b"{}")
            if not isinstance(raw, dict):
                raise ValueError
        except ValueError:
            self._send(400, {"error": "body must be a JSON object"})
            return
        self._run(raw)

    def do_GET(self) -> None:
        self._run({})
