"""Self-update support for the B2 English Course desktop app.

Checks the project's GitHub releases, downloads the asset for the current
platform and stages it so the next launch uses the new version. Standard
library only.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import paths

REPO = "ajjs1ajjs/b2-english-course"
API = f"https://api.github.com/repos/{REPO}"
CACHE_PATH = paths.DATA_DIR / "update.json"
TOKEN_PATH = paths.DATA_DIR / "github-token.txt"
CACHE_SECONDS = 6 * 3600
USER_AGENT = "B2-English-Course/" + paths.VERSION

ASSET_NAMES = {
    "win32": "B2-English-Course.exe",
    "darwin": "B2-English-Course-macos-arm64.zip",
}


def asset_name() -> str:
    return ASSET_NAMES.get(sys.platform, "")


def _platform_label() -> str:
    if sys.platform == "darwin":
        return "macos-arm64"
    if sys.platform == "win32":
        return "windows"
    return sys.platform


# ------------------------------------------------------------------- tokens
def read_token() -> str:
    env = os.environ.get("B2_GITHUB_TOKEN", "").strip()
    if env:
        return env
    try:
        token = TOKEN_PATH.read_text("utf-8").strip()
    except OSError:
        token = ""
    if token:
        return token
    # On developer machines with the GitHub CLI the token is already there.
    try:
        res = subprocess.run(["gh", "auth", "token"], capture_output=True, text=True, timeout=6)
        if res.returncode == 0:
            return res.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        pass
    return ""


def save_token(token: str) -> None:
    paths.DATA_DIR.mkdir(parents=True, exist_ok=True)
    if token.strip():
        TOKEN_PATH.write_text(token.strip() + "\n", "utf-8")
        try:
            os.chmod(TOKEN_PATH, 0o600)
        except OSError:
            pass
    else:
        try:
            TOKEN_PATH.unlink()
        except OSError:
            pass


def has_token() -> bool:
    return bool(read_token())


# ------------------------------------------------------------------ network
def _open(url: str, token: str, timeout: float = 10, raw: bool = False, accept: str | None = None):
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": accept or ("*/*" if raw else "application/vnd.github+json"),
        },
    )
    if not raw:
        request.add_header("X-GitHub-Api-Version", "2022-11-28")
    if token:
        request.add_header("Authorization", f"Bearer {token}")
    return urllib.request.urlopen(request, timeout=timeout)


def _version_tuple(value: str) -> tuple[int, int, int]:
    numbers = [int(n) for n in re.findall(r"\d+", str(value or ""))][:3]
    while len(numbers) < 3:
        numbers.append(0)
    return tuple(numbers)  # type: ignore[return-value]


def _read_cache() -> dict:
    try:
        data = json.loads(CACHE_PATH.read_text("utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _write_cache(payload: dict) -> None:
    try:
        paths.DATA_DIR.mkdir(parents=True, exist_ok=True)
        CACHE_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2), "utf-8")
    except OSError:
        pass


# ----------------------------------------------------------------- checking
def check(force: bool = False, current: str | None = None) -> dict:
    current = current or paths.VERSION
    cached = _read_cache()
    now = int(time.time())
    if not force and cached and now - int(cached.get("checked_at") or 0) < CACHE_SECONDS:
        result = dict(cached)
        result["cached"] = True
    else:
        result = {
            "checked_at": now,
            "latest": None,
            "name": "",
            "notes": "",
            "url": "",
            "published_at": None,
            "asset": None,
            "error": None,
        }
        token = read_token()
        if not token:
            result["error"] = "no-token"
        else:
            try:
                with _open(API + "/releases/latest", token) as response:
                    release = json.loads(response.read().decode("utf-8"))
                wanted = asset_name()
                assets = release.get("assets") or []
                asset = next((a for a in assets if a.get("name") == wanted), None)
                result.update(
                    {
                        "latest": str(release.get("tag_name") or "").lstrip("v") or None,
                        "name": release.get("name") or release.get("tag_name") or "",
                        "notes": release.get("body") or "",
                        "url": release.get("html_url") or "",
                        "published_at": release.get("published_at"),
                        "asset": None if not asset else {
                            "name": asset.get("name"),
                            "size": asset.get("size") or 0,
                            "url": asset.get("browser_download_url"),
                            "api_url": asset.get("url"),
                            "digest": asset.get("digest") or "",
                        },
                    }
                )
            except urllib.error.HTTPError as exc:
                result["error"] = "auth" if exc.code in (401, 403, 404) else f"http-{exc.code}"
            except (urllib.error.URLError, TimeoutError, OSError):
                result["error"] = "offline"
            except (json.JSONDecodeError, ValueError):
                result["error"] = "bad-response"
        _write_cache(result)
        result["cached"] = False

    result["current"] = current
    latest = result.get("latest")
    result["update_available"] = bool(latest) and _version_tuple(latest) > _version_tuple(current)
    if result.get("error") is None and result["update_available"] and not result.get("asset"):
        result["error"] = "no-asset"
    result["platform"] = sys.platform
    result["platform_label"] = _platform_label()
    result["asset_name"] = asset_name()
    result["can_install"] = bool(result.get("asset"))
    result["pending"] = pending_path().is_file()
    result["has_token"] = has_token()
    return result


# --------------------------------------------------------------- installing
def _exe_path() -> Path:
    return Path(sys.executable).resolve()


def pending_path() -> Path:
    if sys.platform == "win32" and paths.FROZEN:
        exe = _exe_path()
        return exe.with_name(exe.stem + ".new.exe")
    return paths.DATA_DIR / "updates" / (asset_name() or "update.bin")


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def download(asset: dict, dest: Path | None = None) -> Path:
    dest = Path(dest) if dest else pending_path()
    dest.parent.mkdir(parents=True, exist_ok=True)
    partial = dest.with_suffix(dest.suffix + ".part")
    token = read_token()
    url = asset.get("api_url") or asset["url"]
    with _open(url, token, timeout=120, raw=True, accept="application/octet-stream") as response, open(partial, "wb") as handle:
        while True:
            chunk = response.read(65536)
            if not chunk:
                break
            handle.write(chunk)
    digest = str(asset.get("digest") or "").lower()
    if digest.startswith("sha256:") and _sha256(partial) != digest.split(":", 1)[1]:
        partial.unlink(missing_ok=True)
        raise ValueError("checksum mismatch")
    if dest.exists():
        dest.unlink()
    partial.replace(dest)
    return dest


def install() -> dict:
    result = check()
    if not result.get("update_available") or not result.get("asset"):
        return {"ok": False, "error": result.get("error") or "no-update", "update": result}
    dest = download(result["asset"])
    if sys.platform == "darwin":
        # Replacing a running .app is not safe; hand the archive to the user.
        try:
            subprocess.Popen(["open", str(dest.parent)])
        except OSError:
            pass
        return {"ok": True, "pending": False, "manual": True, "path": str(dest), "version": result.get("latest")}
    return {"ok": True, "pending": True, "path": str(dest), "version": result.get("latest")}


def apply_pending(exe: Path | None = None) -> bool:
    """Swap a downloaded executable in before the app starts."""
    if sys.platform != "win32" or not paths.FROZEN:
        return False
    exe = Path(exe) if exe else _exe_path()
    new = exe.with_name(exe.stem + ".new.exe")
    backup = exe.with_name(exe.stem + ".old.exe")
    if not new.is_file():
        if backup.is_file():
            try:
                backup.unlink()
            except OSError:
                pass
        return False
    try:
        if backup.exists():
            backup.unlink()
        exe.rename(backup)
        new.rename(exe)
        return True
    except OSError:
        if not exe.exists() and backup.is_file():
            try:
                backup.rename(exe)
            except OSError:
                pass
        return False
