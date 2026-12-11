"""Start Misio on this computer and open it in the browser.

The console stays open while the server runs, so request lines and errors
stay visible. If the server cannot start, the message stays until Enter.
"""

from __future__ import annotations

import socket
import sys
import threading
import time
import traceback
import webbrowser
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen

from serve import Handler, MisioHTTPServer

ROOT = Path(__file__).resolve().parent
HOST = "127.0.0.1"
PREFERRED_PORT = 8765
PAGE_FILES = ("index.html", "app.js", "styles.css")


def choose_port() -> int:
    """First free port from 8765, or 0 so the system picks one."""
    for port in range(PREFERRED_PORT, PREFERRED_PORT + 20):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            try:
                probe.bind((HOST, port))
            except OSError:
                continue
            return port
    return 0


def page_is_up(url: str) -> bool:
    for _ in range(25):
        try:
            with urlopen(url, timeout=1) as response:
                return response.status == 200
        except (URLError, TimeoutError, OSError):
            time.sleep(0.1)
    return False


def hold_for_enter(message: str) -> None:
    print(message, flush=True)
    try:
        input("Press Enter to close.")
    except EOFError:
        pass


def stop_server(server: MisioHTTPServer, thread: threading.Thread) -> None:
    stopper = threading.Thread(target=server.shutdown, name="misio-shutdown", daemon=True)
    stopper.start()
    stopper.join(timeout=2)
    try:
        server.server_close()
    except OSError:
        pass
    thread.join(timeout=2)


def main() -> None:
    missing = [name for name in PAGE_FILES if not (ROOT / name).is_file()]
    if missing:
        hold_for_enter(f"Missing page files: {', '.join(missing)}")
        raise SystemExit(1)

    port = choose_port()
    try:
        server = MisioHTTPServer((HOST, port), Handler)
    except OSError as exc:
        hold_for_enter(f"Could not start the server: {exc}")
        raise SystemExit(1) from exc

    bound_host, bound_port = server.server_address
    url = f"http://{bound_host}:{bound_port}/"
    thread = threading.Thread(target=server.serve_forever, name="misio-server", daemon=True)
    thread.start()

    if not page_is_up(url):
        stop_server(server, thread)
        hold_for_enter(f"The page did not answer at {url}")
        raise SystemExit(1)

    print(f"Misio at {url}", flush=True)
    print("This window shows server messages. Close it to stop.", flush=True)
    if bound_port != PREFERRED_PORT:
        print(f"Port {PREFERRED_PORT} was busy, so this session uses {bound_port}.", flush=True)
    if not webbrowser.open(url):
        print(f"The browser did not open. Use {url}", flush=True)

    try:
        thread.join()
    except KeyboardInterrupt:
        print("\nStopping", flush=True)
    finally:
        stop_server(server, thread)


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception:
        traceback.print_exc()
        hold_for_enter("Misio stopped because of the error above.")
        raise SystemExit(1)
