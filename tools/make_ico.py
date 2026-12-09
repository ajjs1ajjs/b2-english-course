"""Pack the rendered icon PNG into a multi-resolution Windows .ico.

Usage: python tools/make_ico.py [source.png] [target.ico]
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SIZES = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]


def main() -> int:
    source = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "tmp" / "icon-1024.png"
    target = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "app" / "icon.ico"
    image = Image.open(source).convert("RGBA")
    image.save(target, sizes=SIZES)
    print(f"wrote {target} ({', '.join(f'{w}x{h}' for w, h in SIZES)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
