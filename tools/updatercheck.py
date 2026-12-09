"""Offline-safe checks for updater.py (works anonymously on the public repo)."""

from __future__ import annotations

import json
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import paths
import updater

os.environ.pop("B2_GITHUB_TOKEN", None)


def show(label: str, value) -> None:
    print(label, json.dumps(value, ensure_ascii=False, default=str)[:400])


show("version:", paths.VERSION)
show("token:", updater.read_token() or "(none, anonymous GitHub API)")
result = updater.check(force=True, current="1.0.0")
show("check as 1.0.0:", {k: result.get(k) for k in ("current", "latest", "update_available", "error", "asset_name", "can_install")})
asset = result.get("asset")
if asset:
    with tempfile.TemporaryDirectory() as tmp:
        downloaded = updater.download(asset, Path(tmp) / asset["name"])
        print("downloaded:", downloaded.name, downloaded.stat().st_size, "bytes")
        print("sha256:", updater._sha256(downloaded))
else:
    print("no asset to download")

# Exercising the self-swap on a scratch copy (never the real executable).
with tempfile.TemporaryDirectory() as tmp:
    exe = Path(tmp) / "B2-English-Course.exe"
    new = Path(tmp) / "B2-English-Course.new.exe"
    exe.write_bytes(b"old")
    new.write_bytes(b"new")
    paths.FROZEN = True
    swapped = updater.apply_pending(exe=exe)
    print("swap applied:", swapped, "current content:", exe.read_bytes(), "backup:", (Path(tmp) / "B2-English-Course.old.exe").read_bytes())
    paths.FROZEN = False
