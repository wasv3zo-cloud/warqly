"""
Serves the static build of Waraqa with Python only — no Node.js needed.

Usage (from the folder that contains this file):
    python serve.py            -> http://localhost:8000
    python serve.py 8080       -> http://localhost:8080

JavaScript MIME types are set explicitly because some Python/Windows setups
report .mjs files as plain binary, which browsers refuse to run as modules.
"""
import http.server
import mimetypes
import os
import sys
import webbrowser

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "site")


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def guess_type(self, path):
        ext = os.path.splitext(path)[1].lower()
        return mimetypes.types_map.get(ext) or super().guess_type(path)


if __name__ == "__main__":
    url = f"http://localhost:{PORT}"
    print(f"Waraqa is running at {url}  (press Ctrl+C to stop)")
    with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler) as server:
        webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nStopped.")
