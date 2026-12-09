import json
import sys

import genanki


def build(deck_json_path: str, out_path: str) -> None:
    with open(deck_json_path, "r", encoding="utf-8") as f:
        data = json.load(f)

    model = genanki.Model(
        1874202501,
        "B2 Vocabulary (EN → UA)",
        fields=[
            {"name": "Front"},
            {"name": "Back"},
            {"name": "Example"},
            {"name": "Module"},
        ],
        templates=[
            {
                "name": "Card 1",
                "qfmt": "{{Front}}",
                "afmt": (
                    "{{FrontSide}}<hr id=answer>"
                    "<div class='back'>{{Back}}</div>"
                    "<div class='example'>{{Example}}</div>"
                    "<div class='module'>{{Module}}</div>"
                ),
            }
        ],
        css="""
        .card {
          font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
          font-size: 20px; text-align: center; color: #1f2937;
          background: #fbfaf7; padding: 24px;
        }
        .back { font-size: 26px; font-weight: 600; color: #0f766e; margin: 10px 0; }
        .example { font-family: Georgia, serif; font-style: italic; font-size: 17px; color: #4b5563; margin-top: 14px; }
        .module { font-size: 12px; color: #9ca3af; margin-top: 18px; letter-spacing: .08em; text-transform: uppercase; }
        """,
    )

    decks = {}
    for card in data["cards"]:
        mod = int(card["module"])
        name = f"B2 English::{mod:02d} {card['moduleTitle']}"
        if name not in decks:
            decks[name] = genanki.Deck(1874202501 + mod, name)
        note = genanki.Note(
            model=model,
            fields=[
                card["front"],
                card["back"],
                card["example"],
                f"Module {mod} · {card['moduleTitle']}",
            ],
            tags=card.get("tags", []),
            guid=genanki.guid_for(card["front"], card["module"], card["type"]),
        )
        decks[name].add_note(note)

    package = genanki.Package(list(decks.values()))
    package.write_to_file(out_path)
    print(f"✓ apkg: {out_path} ({sum(len(d.notes) for d in decks.values())} notes, {len(decks)} subdecks)")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("usage: make_apkg.py deck.json out.apkg")
    build(sys.argv[1], sys.argv[2])
