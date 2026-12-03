"""
Serves this folder for local testing:  python3 serve.py   (then open http://localhost:8000)

Same as `python3 -m http.server`, with two differences:
  - It tells the browser not to cache anything. Otherwise the browser can keep old copies
    of some files, mix them with new ones after an edit, and the app won't start.
  - It answers on both localhost and 127.0.0.1.

An optional port can be given:  python3 serve.py 8765
"""

import socket
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class NoCacheHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class IPv6Server(ThreadingHTTPServer):
    address_family = socket.AF_INET6


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    handler = partial(NoCacheHandler, directory=str(Path(__file__).parent))

    # One listener per loopback address: localhost can mean either, and only this
    # computer can reach them (nothing is shared on the network).
    servers = [ThreadingHTTPServer(("127.0.0.1", port), handler)]
    try:
        servers.append(IPv6Server(("::1", port), handler))
    except OSError:
        pass  # no IPv6 here; localhost then falls back to 127.0.0.1

    for server in servers[1:]:
        threading.Thread(target=server.serve_forever, daemon=True).start()
    print(f"Serving on http://localhost:{port} and http://127.0.0.1:{port} (Ctrl+C to stop)", flush=True)
    try:
        servers[0].serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
