"""Serve the Expo web export under /admin with SPA navigation fallback."""

from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = (Path(__file__).resolve().parents[2] / "dist").resolve()


class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        path = urlsplit(path).path
        if not path.startswith("/admin/") and path != "/admin":
            return str(ROOT / "__not_found__")
        relative = path.removeprefix("/admin").lstrip("/")
        target = (ROOT / relative).resolve()
        if not target.is_relative_to(ROOT):
            return str(ROOT / "__not_found__")
        return str(target if target.is_file() else ROOT / "index.html")


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8080), Handler).serve_forever()
