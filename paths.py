"""Shared locations and version for the B2 English Course app."""

from __future__ import annotations

import os
import sys
from pathlib import Path

FROZEN = bool(getattr(sys, "frozen", False))

if FROZEN:
    # PyInstaller: bundled resources live in the extraction/bundle directory.
    RESOURCE_ROOT = Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
    EXE_DIR = Path(sys.executable).resolve().parent
    if sys.platform == "darwin":
        # A .app bundle may live in read-only /Applications, so user data goes
        # to Application Support. Set B2_DATA_DIR to keep it portable instead.
        DATA_DIR = Path.home() / "Library" / "Application Support" / "B2 English Course"
    else:
        DATA_DIR = EXE_DIR / "data"
else:
    RESOURCE_ROOT = Path(__file__).resolve().parent
    EXE_DIR = RESOURCE_ROOT
    DATA_DIR = RESOURCE_ROOT / "data"

_override = os.environ.get("B2_DATA_DIR", "").strip()
if _override:
    DATA_DIR = Path(_override).expanduser().resolve()

APP_DIR = RESOURCE_ROOT / "app"
DIST_DIR = RESOURCE_ROOT / "dist"


def _read_version() -> str:
    for path in (RESOURCE_ROOT / "VERSION", Path(__file__).resolve().parent / "VERSION"):
        try:
            text = path.read_text("utf-8").strip()
        except OSError:
            continue
        if text:
            return text
    return "0.0.0"


VERSION = _read_version()
