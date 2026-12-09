import json
import os
import re
import sys

import pymupdf

SECTION_PATTERNS = [
    ("Vocabulary", r"^Vocabulary$"),
    ("Grammar", r"^Grammar ·"),
    ("Reading", r"^Reading$"),
    ("Listening", r"^Listening$"),
    ("Use of English", r"^Use of English$"),
    ("Writing", r"^Writing$"),
    ("Speaking", r"^Speaking$"),
    ("Mini-test", r"^Mini-test$"),
]


def find(pdf_path: str, out_path: str) -> None:
    doc = pymupdf.open(pdf_path)
    nav = {
        "modules": {},
        "titles": {},
        "sections": {},
        "sectionTitles": {},
        "diagnostic": None,
        "final": None,
        "answer": None,
        "scripts": None,
    }

    for i, page in enumerate(doc):
        text = page.get_text()
        lines = [line.strip() for line in text.splitlines() if line.strip()]

        for n in range(1, 12):
            digits = r"\s*".join(str(n))
            marker_re = rf"M\s*O\s*D\s*U\s*L\s*E\s*{digits}\s*·\s*W\s*E\s*E\s*K\s*{digits}"
            if str(n) not in nav["modules"] and re.search(marker_re, text):
                nav["modules"][str(n)] = i + 1
                pos = next((idx for idx, line in enumerate(lines) if re.search(marker_re, line)), None)
                nav["titles"][str(n)] = lines[pos + 1] if pos is not None and pos + 1 < len(lines) else f"Module {n}"

        if lines and lines[0] == "Diagnostic test" and nav["diagnostic"] is None:
            nav["diagnostic"] = i + 1
        if lines and lines[0] == "Final test & review" and nav["final"] is None:
            nav["final"] = i + 1
        if "Answer key · Відповіді" in text and nav["answer"] is None:
            nav["answer"] = i + 1
        if "Listening scripts · Скрипти аудіювання" in text and nav["scripts"] is None:
            nav["scripts"] = i + 1

    module_pages = sorted((int(k), v) for k, v in nav["modules"].items())
    for idx, (mid, start) in enumerate(module_pages):
        end = module_pages[idx + 1][1] if idx + 1 < len(module_pages) else (nav["final"] or doc.page_count + 1)
        sections = {}
        titles = {}
        for i in range(start - 1, min(end - 1, doc.page_count)):
            lines = [line.strip() for line in doc[i].get_text().splitlines() if line.strip()]
            for key, pattern in SECTION_PATTERNS:
                if key in sections:
                    continue
                for line in lines:
                    if re.match(pattern, line):
                        sections[key] = i + 1
                        titles[key] = line
                        break
        nav["sections"][str(mid)] = sections
        nav["sectionTitles"][str(mid)] = titles

    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(nav, fh, ensure_ascii=False, indent=2)

    print(
        "nav: modules {}/11, diagnostic {}, final {}, answer {}, scripts {}".format(
            len(nav["modules"]), nav["diagnostic"], nav["final"], nav["answer"], nav["scripts"]
        )
    )


def outline(pdf_path: str, nav_path: str) -> None:
    doc = pymupdf.open(pdf_path)
    with open(nav_path, encoding="utf-8") as fh:
        nav = json.load(fh)

    toc = [
        [1, "English for Upper-Intermediate", 1],
        [1, "Як користуватися курсом", 2],
        [1, "Зміст", 3],
    ]
    if nav.get("diagnostic"):
        toc.append([1, "Diagnostic test", nav["diagnostic"]])

    for mid in range(1, 12):
        start = nav["modules"].get(str(mid))
        if not start:
            continue
        title = nav["titles"].get(str(mid), f"Module {mid}")
        toc.append([1, f"{mid}. {title}", start])
        sections = nav["sections"].get(str(mid), {})
        section_titles = nav["sectionTitles"].get(str(mid), {})
        for key, _ in SECTION_PATTERNS:
            if key in sections:
                label = section_titles.get(key, key) if key == "Grammar" else key
                toc.append([2, label, sections[key]])

    if nav.get("final"):
        toc.append([1, "Final test & review", nav["final"]])
    if nav.get("answer"):
        toc.append([1, "Answer key · Відповіді", nav["answer"]])
    if nav.get("scripts"):
        toc.append([1, "Listening scripts · Скрипти аудіювання", nav["scripts"]])

    doc.set_toc(toc)
    doc.saveIncr()
    doc.close()
    print(f"outline: {len(toc)} bookmarks")


if __name__ == "__main__":
    if len(sys.argv) != 4 or sys.argv[1] not in {"find", "outline"}:
        print("usage: pdf_nav.py find|outline <pdf> <nav.json>", file=sys.stderr)
        sys.exit(2)
    if sys.argv[1] == "find":
        find(sys.argv[2], sys.argv[3])
    else:
        outline(sys.argv[2], sys.argv[3])
