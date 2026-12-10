"""Generate per-word en-GB mp3 files for the Anki deck (optional, needs edge-tts).

Usage:
    pip install edge-tts
    python tools/make_audio.py dist/anki/deck.json dist/anki/audio
    set B2_ANKI_AUDIO_DIR=dist/anki/audio
    python tools/make_apkg.py dist/anki/deck.json dist/anki/b2-vocabulary.apkg

The default build does not call this script: it needs network access and
would slow every rebuild down. The app itself uses browser TTS offline.
"""

import asyncio
import json
import re
import sys
from pathlib import Path

VOICE = "en-GB-SoniaNeural"


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") + ".mp3"


async def main(deck_path: str, out_dir: str) -> None:
    try:
        import edge_tts  # type: ignore
    except ImportError:
        raise SystemExit("edge-tts is not installed: pip install edge-tts")
    data = json.loads(Path(deck_path).read_text(encoding="utf-8"))
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    done = 0
    for card in data["cards"]:
        target = out / slugify(card["front"])
        if target.is_file():
            continue
        await edge_tts.Communicate(card["front"], VOICE).save(str(target))
        done += 1
    print(f"audio: {done} new files, total in {out}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("usage: make_audio.py deck.json out-dir")
    asyncio.run(main(sys.argv[1], sys.argv[2]))
