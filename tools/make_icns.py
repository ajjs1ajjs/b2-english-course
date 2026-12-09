"""Pack a square PNG into a macOS .icns icon.

Usage: python tools/make_icns.py [source.png] [target.icns]

Pure Python (no macOS tools needed): ICNS is a simple container of PNG
frames, which macOS accepts for every modern icon size.
"""

from __future__ import annotations

import io
import struct
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
# ICNS element type -> pixel size (1x and 2x variants).
ELEMENTS = [
    (b"icp4", 16),
    (b"icp5", 32),
    (b"icp6", 64),
    (b"ic07", 128),
    (b"ic08", 256),
    (b"ic09", 512),
    (b"ic10", 1024),
]


def main() -> int:
    source = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "tmp" / "icon-1024.png"
    target = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "app" / "icon.icns"
    image = Image.open(source).convert("RGBA")
    if image.width < 1024:
        raise SystemExit(f"{source} is {image.width}px, render at least 1024px first")

    chunks = []
    for kind, size in ELEMENTS:
        frame = image.resize((size, size), Image.LANCZOS)
        buffer = io.BytesIO()
        frame.save(buffer, format="PNG")
        data = buffer.getvalue()
        chunks.append(kind + struct.pack(">I", len(data) + 8) + data)

    body = b"".join(chunks)
    target.write_bytes(b"icns" + struct.pack(">I", len(body) + 8) + body)
    print(f"wrote {target}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
