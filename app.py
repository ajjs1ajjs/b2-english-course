#!/usr/bin/env python3
"""B2 English Course — desktop launcher.

Starts the local server and opens a chromeless app window (Edge or Chrome).
All data stays on this computer in data/b2-app.db.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import threading
import time
import traceback
import urllib.request
import webbrowser
from datetime import datetime
from pathlib import Path

import paths

FROZEN = paths.FROZEN
ROOT = paths.RESOURCE_ROOT
DATA_DIR = paths.DATA_DIR
LOG_PATH = DATA_DIR / "app.log"
URL = "http://127.0.0.1:8765/"

os.environ.setdefault("PYTHONUTF8", "1")


def log(message: str) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    line = f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] {message}\n"
    try:
        with open(LOG_PATH, "a", encoding="utf-8") as fh:
            fh.write(line)
    except OSError:
        pass
    if sys.stdout and not getattr(sys, "frozen", False):
        try:
            print(message, flush=True)
        except Exception:
            pass


def is_our_server() -> bool:
    try:
        with urllib.request.urlopen(URL + "api/health", timeout=0.7) as res:
            data = json.loads(res.read().decode("utf-8"))
            return res.status == 200 and data.get("app") == "b2-course"
    except Exception:
        return False


def browser_candidates() -> list[str]:
    items: list[str] = []
    env = os.environ.get("B2_BROWSER")
    if env:
        items.append(env)
    if sys.platform == "win32":
        local = os.environ.get("LOCALAPPDATA", "")
        program_files = os.environ.get("ProgramFiles", r"C:\Program Files")
        program_files_x86 = os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")
        if local:
            items.append(str(Path(local) / "Google" / "Chrome" / "Application" / "chrome.exe"))
        items += [
            # Chrome first: a fresh Chrome profile does not inherit the Windows
            # account and shows no Edge sync/sign-in prompts.
            str(Path(program_files) / "Google" / "Chrome" / "Application" / "chrome.exe"),
            str(Path(program_files_x86) / "Google" / "Chrome" / "Application" / "chrome.exe"),
            str(Path(local) / "Microsoft" / "Edge" / "Application" / "msedge.exe") if local else "",
            str(Path(program_files_x86) / "Microsoft" / "Edge" / "Application" / "msedge.exe"),
            str(Path(program_files) / "Microsoft" / "Edge" / "Application" / "msedge.exe"),
        ]
    elif sys.platform == "darwin":
        items += [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        ]
    else:
        items += [
            "/usr/bin/google-chrome",
            "/usr/bin/google-chrome-stable",
            "/usr/bin/chromium",
            "/usr/bin/chromium-browser",
            "/usr/bin/microsoft-edge",
        ]
    items = [item for item in items if item]
    for name in ("google-chrome", "chromium", "chromium-browser", "chrome", "msedge", "microsoft-edge"):
        found = shutil.which(name)
        if found:
            items.append(found)
    seen: set[str] = set()
    unique = []
    for item in items:
        key = item.lower()
        if key not in seen and Path(item).is_file():
            seen.add(key)
            unique.append(item)
    return unique


def profile_dir() -> Path:
    return DATA_DIR / "browser-profile"


def profile_browser_count(profile: Path) -> int:
    """Count Chrome/Edge processes using our profile (Windows).

    When a browser is already running with this profile, a new launch just
    hands the URL over and exits. Counting the remaining processes lets the
    server stay alive while that window is still open.
    """
    if sys.platform != "win32":
        return 0
    escaped = str(profile).replace("'", "''")
    script = (
        "$n = 0; "
        "Get-CimInstance Win32_Process | "
        "Where-Object { ($_.Name -eq 'msedge.exe' -or $_.Name -eq 'chrome.exe') "
        f"-and $_.CommandLine -like '*{escaped}*' }} | "
        "ForEach-Object { $n++ }; $n"
    )
    try:
        res = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
            capture_output=True, text=True, timeout=20,
        )
        return int(res.stdout.strip() or 0)
    except (OSError, subprocess.SubprocessError, ValueError):
        return 0


def launch_window() -> subprocess.Popen | None:
    browsers = browser_candidates()
    if not browsers:
        return None
    exe = browsers[0]
    profile = profile_dir()
    profile.mkdir(parents=True, exist_ok=True)
    args = [
        exe,
        f"--app={URL}",
        f"--user-data-dir={profile}",
        "--window-size=1440,940",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-background-mode",
        "--disable-sync",
        "--disable-features=Translate,MediaRouter",
        "--lang=uk",
    ]
    log(f"launching: {exe}")
    try:
        return subprocess.Popen(
            args,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except OSError as exc:
        log(f"browser launch failed: {exc}")
        return None


def run() -> int:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    log("starting B2 Course app")
    log(f"resources={ROOT} data={DATA_DIR} hub_exists={(ROOT / 'app' / 'hub.html').is_file()} exe={sys.executable}")

    import updater

    if updater.apply_pending():
        log("applied pending update; restarting the new version")
        try:
            subprocess.Popen([sys.executable, *sys.argv[1:]])
        except OSError as exc:
            log(f"could not restart after update: {exc}")
        return 0

    import server as backend

    if is_our_server():
        log("server already running; opening a window")
        launch_window()
        return 0

    try:
        server = backend.make_server()
    except OSError as exc:
        log(f"cannot start server on port {backend.PORT}: {exc}")
        if is_our_server():
            launch_window()
            return 0
        return 1

    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    if not backend.wait_for_server():
        log("server did not become ready")
        server.shutdown()
        return 1
    log(f"server ready at {URL}")

    if "--no-window" in sys.argv:
        log("running in server-only mode (Ctrl+C to stop)")
        try:
            threading.Event().wait()
        except KeyboardInterrupt:
            pass
        finally:
            server.shutdown()
            server.server_close()
        return 0

    proc = launch_window()
    if proc is None:
        log("no supported browser found; opening the default browser")
        webbrowser.open(URL)
        log("close this window or press Ctrl+C to stop the server")
        try:
            threading.Event().wait()
        except KeyboardInterrupt:
            pass
    else:
        started = time.time()
        proc.wait()
        if time.time() - started < 8:
            # The browser hands the URL to an already running instance and
            # exits. Keep the server up while that window is still open.
            time.sleep(1.5)
            profile = profile_dir()
            if profile_browser_count(profile) > 0:
                log("window still open in another browser process; waiting for it to close")
                while profile_browser_count(profile) > 0:
                    time.sleep(3)

    log("window closed; stopping server")
    server.shutdown()
    server.server_close()
    return 0


def main() -> int:
    try:
        return run()
    except Exception:
        log("unhandled error:\n" + traceback.format_exc())
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
