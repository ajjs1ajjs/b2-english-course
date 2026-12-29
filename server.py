#!/usr/bin/env python3
"""Local server for the B2 English Course desktop app.

Only the Python standard library is used. The server binds to 127.0.0.1 and
serves the hub UI, the interactive course, the PDF workbook and a small JSON
API backed by SQLite.
"""

from __future__ import annotations

import json
import mimetypes
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import threading
import time
from datetime import date, datetime, timedelta
from html import escape as html_escape
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

import paths
import updater

FROZEN = bool(getattr(sys, "frozen", False))
ROOT = paths.RESOURCE_ROOT
APP_DIR = paths.APP_DIR
DIST_DIR = paths.DIST_DIR
DATA_DIR = paths.DATA_DIR
MATERIALS_DIR = DATA_DIR / "materials"
DB_PATH = DATA_DIR / "b2-app.db"
BACKUP_DIR = DATA_DIR / "backups"
HOST = "127.0.0.1"
PORT = 8765
APP_VERSION = paths.VERSION

MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".pdf": "application/pdf",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
}

DEFAULT_SETTINGS = {
    "name": "",
    "weekly_goal": 180,
    "theme": "light",
    "last_view": "dashboard",
    "last_hash": "#/",
    "easy_mode": True,
    "tts_rate": 0.92,
    "font_scale": "normal",
    "weekly_days": [1, 3, 5],
    "new_cards_day": 10,
    "focus_minutes": 25,
}

ALLOWED_VIEWS = {"dashboard", "course", "review", "pdf", "anki", "notes", "settings"}

MISSING_PAGE = """<!doctype html>
<html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>B2 English Course</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center;
         font-family: "Segoe UI", system-ui, sans-serif; background: #f3f1ec; color: #17211e; }
  main { max-width: 460px; padding: 40px 32px; text-align: center; }
  .mark { width: 64px; height: 64px; margin: 0 auto 20px; border-radius: 19px; display: grid;
          place-items: center; font: 700 23px Georgia, serif; color: #06201b;
          background: linear-gradient(140deg, #7ef2e2, #2dd4bf 55%, #14b8a6); }
  h1 { font: 400 26px Georgia, serif; margin: 0 0 12px; }
  p { margin: 0 0 14px; font-size: 14px; line-height: 1.6; color: #68756f; }
  a { display: inline-block; margin-top: 8px; padding: 10px 18px; border-radius: 11px;
      background: #0f766e; color: #fff; text-decoration: none; font-size: 13px; font-weight: 600; }
  @media (prefers-color-scheme: dark) {
    body { background: #0c1311; color: #edf5f1; }
    p { color: #93a49d; }
    a { background: #2dd4bf; color: #06201b; }
  }
</style></head>
<body><main>
  <div class="mark">B2</div>
  <h1>Файли застосунку не знайдено</h1>
  <p>Схоже, оновлення або розпакування exe завершилося неповно. Завантажте останню версію застосунку ще раз і запустіть її.</p>
  <a href="https://github.com/ajjs1ajjs/b2-english-course/releases/latest">Відкрити останній реліз</a>
</main></body></html>"""


def missing_page_html() -> bytes:
    """Missing-files page with diagnostics, so a screenshot identifies the cause."""
    details = (
        f"version={APP_VERSION} frozen={FROZEN} "
        f"resources={ROOT} expected={APP_DIR / 'hub.html'} "
        f"hub_exists={(APP_DIR / 'hub.html').is_file()} exe={sys.executable}"
    )
    page = MISSING_PAGE.replace(
        "</main>",
        f"<p style='font-family:monospace;font-size:10px;word-break:break-all'>{html_escape(details)}</p></main>",
    )
    return page.encode("utf-8")


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def log_error(message: str) -> None:
    """Write diagnostics when a console exists (windowed exe has none)."""
    stream = sys.stderr
    if stream is None:
        return
    try:
        stream.write(message + "\n")
        stream.flush()
    except Exception:
        pass


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


def prepare_materials() -> None:
    """Copy the PDF and Anki deck next to the executable on first run or upgrade.

    In a frozen build those files live in a temporary extraction directory
    that is removed on exit, so opening them from the app would leave dead
    links behind. Keeping a copy in data/materials makes them durable, and
    comparing the version stamp ensures updates refresh both PDF and Anki.
    """
    if not FROZEN:
        return
    MATERIALS_DIR.mkdir(parents=True, exist_ok=True)
    stamp = MATERIALS_DIR / ".version"
    stale = True
    try:
        stale = stamp.read_text("utf-8").strip() != APP_VERSION
    except OSError:
        stale = True
    pdf = DIST_DIR / "b2-course.pdf"
    if pdf.is_file() and (stale or not (MATERIALS_DIR / pdf.name).is_file()):
        shutil.copy2(pdf, MATERIALS_DIR / pdf.name)
    anki_src = DIST_DIR / "anki"
    anki_dst = MATERIALS_DIR / "anki"
    if anki_src.is_dir() and (stale or not anki_dst.exists()):
        shutil.copytree(anki_src, anki_dst, dirs_exist_ok=True)
    try:
        stamp.write_text(APP_VERSION, encoding="utf-8")
    except OSError:
        pass


def snapshot_db(reason: str = "manual") -> str | None:
    """Copy the SQLite database into data/backups/ (keeps the last 10)."""
    try:
        BACKUP_DIR.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        dest = BACKUP_DIR / f"b2-app-{stamp}-{reason}.db"
        src = connect()
        try:
            dst = sqlite3.connect(str(dest))
            try:
                src.backup(dst)
            finally:
                dst.close()
        finally:
            src.close()
        files = sorted(BACKUP_DIR.glob("b2-app-*.db"))
        for old in files[:-10]:
            try:
                old.unlink()
            except OSError:
                pass
        return str(dest)
    except Exception as exc:  # snapshot must never break the request
        log_error(f"snapshot failed: {exc}")
        return None


def init_db() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    prepare_materials()
    with connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS notes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                module INTEGER NOT NULL DEFAULT 0,
                text TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS study_log (
                day TEXT PRIMARY KEY,
                seconds INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS course_state (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )
        for key, value in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)",
                (key, json.dumps(value, ensure_ascii=False)),
            )
        conn.execute(
            "INSERT OR IGNORE INTO course_state(id, json, updated_at) VALUES (1, ?, ?)",
            (json.dumps({"progress": {}, "srs": {}, "theme": "light", "attempts": {}, "drafts": {}}, ensure_ascii=False), now_iso()),
        )


def read_settings(conn: sqlite3.Connection) -> dict:
    settings = dict(DEFAULT_SETTINGS)
    for row in conn.execute("SELECT key, value FROM settings"):
        try:
            settings[row["key"]] = json.loads(row["value"])
        except (TypeError, json.JSONDecodeError):
            pass
    return settings


def read_course_state(conn: sqlite3.Connection) -> dict:
    row = conn.execute("SELECT json, updated_at FROM course_state WHERE id = 1").fetchone()
    if not row:
        return {"progress": {}, "srs": {}, "theme": "light", "attempts": {}, "drafts": {}, "updatedAt": None}
    try:
        data = json.loads(row["json"])
    except (TypeError, json.JSONDecodeError):
        data = {}
    if not isinstance(data, dict):
        data = {}
    return {
        "progress": data.get("progress") if isinstance(data.get("progress"), dict) else {},
        "srs": data.get("srs") if isinstance(data.get("srs"), dict) else {},
        "attempts": data.get("attempts") if isinstance(data.get("attempts"), dict) else {},
        "drafts": data.get("drafts") if isinstance(data.get("drafts"), dict) else {},
        "theme": data.get("theme") if data.get("theme") in {"light", "dark"} else "light",
        "updatedAt": row["updated_at"],
    }


def read_study(conn: sqlite3.Connection, days: int | None = None) -> list[dict]:
    if days:
        since = (date.today() - timedelta(days=days)).isoformat()
        rows = conn.execute(
            "SELECT day, seconds FROM study_log WHERE day >= ? ORDER BY day", (since,)
        )
    else:
        rows = conn.execute("SELECT day, seconds FROM study_log ORDER BY day")
    return [{"day": row["day"], "seconds": row["seconds"]} for row in rows]


def read_notes(conn: sqlite3.Connection) -> list[dict]:
    return [
        {
            "id": row["id"],
            "module": row["module"],
            "text": row["text"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }
        for row in conn.execute("SELECT * FROM notes ORDER BY updated_at DESC, id DESC")
    ]


def merge_progress(old: dict, new: dict) -> dict:
    merged = {k: dict(v) if isinstance(v, dict) else v for k, v in old.items()}
    for module, values in new.items():
        if not isinstance(values, dict):
            continue
        target = merged.setdefault(module, {})
        if not isinstance(target, dict):
            target = {}
            merged[module] = target
        for key, value in values.items():
            current = target.get(key)
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                if isinstance(current, (int, float)) and not isinstance(current, bool):
                    target[key] = max(current, value)
                else:
                    target[key] = value
            else:
                target[key] = 1 if (value or current) else 0
    return merged


def merge_srs(old: dict, new: dict) -> dict:
    merged = dict(old)
    for key, value in new.items():
        if not isinstance(value, dict):
            continue
        current = merged.get(key)
        if not isinstance(current, dict):
            merged[key] = value
            continue
        new_score = (int(value.get("seen") or 0), int(value.get("last") or 0), int(value.get("box") or 0))
        old_score = (int(current.get("seen") or 0), int(current.get("last") or 0), int(current.get("box") or 0))
        if new_score >= old_score:
            merged[key] = value
    return merged


def merge_attempts(old: dict, new: dict) -> dict:
    """Per-exercise attempt journal: keep the highest wrong/tries counts."""
    merged = {k: dict(v) if isinstance(v, dict) else {} for k, v in old.items()}
    for key, value in new.items():
        if not isinstance(value, dict):
            continue
        current = merged.get(key, {})
        merged[key] = {
            "tries": max(int(current.get("tries") or 0), int(value.get("tries") or 0)),
            "wrong": max(int(current.get("wrong") or 0), int(value.get("wrong") or 0)),
            "done": bool(current.get("done") or value.get("done")),
            "firstTry": bool(current.get("firstTry") or value.get("firstTry")),
            "last": max(int(current.get("last") or 0), int(value.get("last") or 0)),
        }
    return merged


def merge_drafts(old: dict, new: dict) -> dict:
    """Writing/speaking drafts: the most recently edited copy wins."""
    merged = dict(old)
    for key, value in new.items():
        if not isinstance(value, dict):
            continue
        current = merged.get(key)
        if not isinstance(current, dict) or int(value.get("updated") or 0) >= int(current.get("updated") or 0):
            merged[key] = value
    return merged


def prefs_payload(settings: dict) -> dict:
    return {
        "easy": bool(settings.get("easy_mode", True)),
        "ttsRate": float(settings.get("tts_rate") or 0.92),
        "fontScale": settings.get("font_scale") if settings.get("font_scale") in {"normal", "large"} else "normal",
        "newLimit": int(settings.get("new_cards_day") or 10),
    }


def meta_payload() -> dict:
    path = DIST_DIR / "course-meta.json"
    try:
        return json.loads(path.read_text("utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"modules": [], "vocabTotal": 0, "diagnostic": {"questions": 15}, "final": {"questions": 20}}


def search_index(query: str, limit: int = 30) -> list[dict]:
    q = (query or "").strip().lower()
    if len(q) < 2:
        return []
    path = DIST_DIR / "search-index.json"
    try:
        entries = json.loads(path.read_text("utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    results = []
    for entry in entries if isinstance(entries, list) else []:
        haystack = f"{entry.get('title','')} {entry.get('label','')} {entry.get('text','')}".lower()
        if q in haystack:
            results.append(entry)
        if len(results) >= limit:
            break
    return results


def report_state() -> dict:
    with connect() as conn:
        return {
            "app": {"version": APP_VERSION, "platform": sys.platform},
            "settings": read_settings(conn),
            "notes": read_notes(conn),
            "study": read_study(conn),
            "course": read_course_state(conn),
            "serverTime": now_iso(),
        }


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "B2Course/" + APP_VERSION
    ALLOWED_HOSTS = {f"{HOST}:{PORT}", f"localhost:{PORT}"}
    ALLOWED_ORIGINS = {f"http://{HOST}:{PORT}", f"http://localhost:{PORT}"}

    # quiet by default; set B2_DEBUG=1 for request logs
    def log_message(self, fmt: str, *args) -> None:
        if os.environ.get("B2_DEBUG"):
            log_error("%s - %s" % (self.address_string(), fmt % args))

    def request_allowed(self) -> bool:
        """Only accept requests addressed to this local app.

        This blocks other websites from poking the local API (CSRF / DNS
        rebinding) without affecting the app itself or local scripts.
        """
        host = (self.headers.get("Host") or "").strip().lower()
        if host and host not in self.ALLOWED_HOSTS:
            return False
        origin = (self.headers.get("Origin") or "").strip().lower()
        if origin and origin not in self.ALLOWED_ORIGINS:
            return False
        return True

    # ---------------- helpers ----------------
    def send_json(self, payload, status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def send_error_json(self, status: int, message: str) -> None:
        self.send_json({"ok": False, "error": message}, status)

    def read_json(self) -> dict:
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length > 6_000_000:
            raise ValueError("request too large")
        raw = self.rfile.read(length) if length else b"{}"
        if not raw:
            return {}
        try:
            data = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise ValueError("invalid JSON") from exc
        if not isinstance(data, dict):
            raise ValueError("JSON object expected")
        return data

    def serve_bytes(self, body: bytes, content_type: str, status: int = 200,
                    download: str | None = None, cache: str = "no-store") -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        if download:
            self.send_header("Content-Disposition", f'attachment; filename="{download}"')
        self.end_headers()
        self.wfile.write(body)

    def serve_file(self, path: Path, download: str | None = None, cache: str = "no-store") -> None:
        try:
            size = path.stat().st_size
            fh = open(path, "rb")
        except OSError:
            self.send_error_json(404, "file not found")
            return
        ctype = MIME.get(path.suffix.lower()) or mimetypes.guess_type(str(path))[0] or "application/octet-stream"
        range_header = self.headers.get("Range")
        start, end = 0, size - 1
        status = 200
        if range_header:
            match = re.match(r"bytes=(\d*)-(\d*)$", range_header.strip())
            if match:
                if match.group(1) == "" and match.group(2):
                    length = int(match.group(2))
                    start = max(0, size - length)
                    end = size - 1
                else:
                    start = int(match.group(1) or 0)
                    end = int(match.group(2)) if match.group(2) else size - 1
                end = min(end, size - 1)
                if start > end or start >= size:
                    fh.close()
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                status = 206
        length = end - start + 1
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", cache)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("X-Content-Type-Options", "nosniff")
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        if download:
            self.send_header("Content-Disposition", f'attachment; filename="{download}"')
        self.end_headers()
        try:
            fh.seek(start)
            remaining = length
            while remaining > 0:
                chunk = fh.read(min(65536, remaining))
                if not chunk:
                    break
                self.wfile.write(chunk)
                remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
        finally:
            fh.close()

    def serve_static(self, base: Path, relative: str) -> None:
        try:
            target = (base / unquote(relative)).resolve()
            target.relative_to(base.resolve())
        except (ValueError, OSError):
            self.send_error_json(404, "not found")
            return
        if not target.is_file():
            self.send_error_json(404, "not found")
            return
        self.serve_file(target)

    def not_found(self, path: str) -> None:
        """API paths keep JSON errors; stale page links land back in the app."""
        if path.startswith("/api/"):
            log_error(f"404 {path}")
            self.send_error_json(404, f"not found: {path}")
        elif (APP_DIR / "hub.html").is_file():
            self.send_response(302)
            self.send_header("Location", "/")
            self.send_header("Content-Length", "0")
            self.end_headers()
        else:
            self.serve_bytes(missing_page_html(), "text/html; charset=utf-8", status=500)

    def course_page(self) -> bytes:
        path = DIST_DIR / "b2-course.html"
        try:
            html = path.read_text("utf-8")
        except OSError:
            return b"<h1>Course not built</h1><p>Run <code>node build.mjs</code> first.</p>"
        state = report_state()["course"]
        with connect() as conn:
            state["prefs"] = prefs_payload(read_settings(conn))
        payload = json.dumps(state, ensure_ascii=False).replace("</", "<\\/")
        inject = (
            "<script>window.__B2_STATE__ = " + payload + ";</script>\n"
            '<script src="/app/course-sync.js"></script>\n'
        )
        return html.replace("</head>", inject + "</head>", 1).encode("utf-8")

    # ---------------- GET ----------------
    def do_GET(self) -> None:
        if not self.request_allowed():
            self.send_error_json(403, "forbidden")
            return
        path = urlparse(self.path).path
        try:
            if path == "/api/health":
                self.send_json({"ok": True, "app": "b2-course", "version": APP_VERSION, "port": PORT})
            elif path == "/api/state":
                self.send_json(report_state())
            elif path == "/api/meta":
                self.send_json(meta_payload())
            elif path == "/api/search":
                query = (parse_qs(urlparse(self.path).query).get("q") or [""])[0]
                self.send_json({"ok": True, "results": search_index(query)})
            elif path == "/api/backups":
                names = [p.name for p in sorted(BACKUP_DIR.glob("*.db"))][-10:] if BACKUP_DIR.is_dir() else []
                self.send_json({"ok": True, "backups": names})
            elif path == "/api/update":
                self.send_json(updater.check())
            elif path == "/api/course-state":
                with connect() as conn:
                    self.send_json(read_course_state(conn))
            elif path == "/api/backup":
                payload = report_state()
                payload["exportedAt"] = now_iso()
                payload["app"] = {"name": "B2 English Course", "version": APP_VERSION}
                body = json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")
                self.serve_bytes(body, "application/json; charset=utf-8",
                                 download=f"b2-backup-{date.today().isoformat()}.json")
            elif path in {"/", "/index.html"}:
                if (APP_DIR / "hub.html").is_file():
                    self.serve_static(APP_DIR, "hub.html")
                else:
                    self.serve_bytes(missing_page_html(), "text/html; charset=utf-8", status=500)
            elif path == "/course":
                body = self.course_page()
                self.serve_bytes(body, "text/html; charset=utf-8")
            elif path == "/pdf":
                self.serve_file(DIST_DIR / "b2-course.pdf", cache="private, max-age=300")
            elif path == "/favicon.ico":
                icon = APP_DIR / "icon.ico"
                if not icon.is_file():
                    icon = APP_DIR / "icon.svg"
                if icon.is_file():
                    self.serve_file(icon)
                else:
                    self.send_response(204)
                    self.send_header("Content-Length", "0")
                    self.end_headers()
            elif path.startswith("/app/"):
                self.serve_static(APP_DIR, path[len("/app/"):])
            elif path.startswith("/dist/"):
                self.serve_static(DIST_DIR, path[len("/dist/"):])
            else:
                self.not_found(path)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
        except Exception as exc:  # keep the app alive on unexpected errors
            log_error(f"GET {path} failed: {exc}")
            self.send_error_json(500, "internal error")

    # ---------------- POST ----------------
    def do_POST(self) -> None:
        if not self.request_allowed():
            self.send_error_json(403, "forbidden")
            return
        path = urlparse(self.path).path
        try:
            data = self.read_json()
            if path == "/api/course-state":
                self.save_course_state(data)
            elif path == "/api/course-state/reset":
                snapshot_db("before-reset")
                with connect() as conn:
                    conn.execute(
                        "UPDATE course_state SET json = ?, updated_at = ? WHERE id = 1",
                        (json.dumps({"progress": {}, "srs": {}, "attempts": {}, "drafts": {},
                                     "theme": read_settings(conn).get("theme", "light")},
                                    ensure_ascii=False), now_iso()),
                    )
                self.send_json({"ok": True})
            elif path == "/api/backup/snapshot":
                created = snapshot_db("manual")
                self.send_json({"ok": True, "snapshot": created})
            elif path == "/api/backup/import":
                self.import_backup(data)
            elif path == "/api/session":
                seconds = max(0, min(600, int(data.get("seconds") or 0)))
                if seconds:
                    with connect() as conn:
                        conn.execute(
                            "INSERT INTO study_log(day, seconds) VALUES (?, ?) "
                            "ON CONFLICT(day) DO UPDATE SET seconds = seconds + excluded.seconds",
                            (date.today().isoformat(), seconds),
                        )
                        study = read_study(conn)
                else:
                    with connect() as conn:
                        study = read_study(conn)
                self.send_json({"ok": True, "study": study})
            elif path == "/api/settings":
                self.save_settings(data)
            elif path == "/api/notes":
                self.save_note(data)
            elif path == "/api/update/check":
                self.send_json(updater.check(force=True))
            elif path == "/api/update/install":
                snapshot_db("before-update")
                result = updater.install()
                self.send_json(result, 200 if result.get("ok") else 400)
            elif path == "/api/open":
                self.open_target(data)
            else:
                self.send_error_json(404, "not found")
        except ValueError as exc:
            self.send_error_json(400, str(exc))
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
        except Exception as exc:
            log_error(f"POST {path} failed: {exc}")
            self.send_error_json(500, "internal error")

    def do_DELETE(self) -> None:
        if not self.request_allowed():
            self.send_error_json(403, "forbidden")
            return
        path = urlparse(self.path).path
        try:
            match = re.match(r"^/api/notes/(\d+)$", path)
            if not match:
                self.send_error_json(404, "not found")
                return
            with connect() as conn:
                conn.execute("DELETE FROM notes WHERE id = ?", (int(match.group(1)),))
            self.send_json({"ok": True})
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
        except Exception as exc:
            log_error(f"DELETE {path} failed: {exc}")
            self.send_error_json(500, "internal error")

    # ---------------- API implementations ----------------
    def save_course_state(self, data: dict) -> None:
        incoming_progress = data.get("progress") if isinstance(data.get("progress"), dict) else {}
        incoming_srs = data.get("srs") if isinstance(data.get("srs"), dict) else {}
        incoming_attempts = data.get("attempts") if isinstance(data.get("attempts"), dict) else {}
        incoming_drafts = data.get("drafts") if isinstance(data.get("drafts"), dict) else {}
        incoming_prefs = data.get("prefs") if isinstance(data.get("prefs"), dict) else {}
        incoming_theme = data.get("theme") if data.get("theme") in {"light", "dark"} else None
        force = bool(data.get("force"))
        with connect() as conn:
            current = read_course_state(conn)
            if force:
                progress = incoming_progress
                srs = incoming_srs
                attempts = incoming_attempts
                drafts = incoming_drafts
            else:
                progress = merge_progress(current["progress"], incoming_progress)
                srs = merge_srs(current["srs"], incoming_srs)
                attempts = merge_attempts(current["attempts"], incoming_attempts)
                drafts = merge_drafts(current["drafts"], incoming_drafts)
            theme = incoming_theme or current["theme"]
            stamp = now_iso()
            conn.execute(
                "UPDATE course_state SET json = ?, updated_at = ? WHERE id = 1",
                (json.dumps({"progress": progress, "srs": srs, "attempts": attempts,
                             "drafts": drafts, "theme": theme}, ensure_ascii=False), stamp),
            )
            if incoming_theme:
                conn.execute(
                    "UPDATE settings SET value = ? WHERE key = 'theme'",
                    (json.dumps(theme),),
                )
            pref_updates = self._prefs_to_settings(incoming_prefs)
            for key, value in pref_updates.items():
                conn.execute(
                    "INSERT INTO settings(key, value) VALUES (?, ?) "
                    "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    (key, json.dumps(value, ensure_ascii=False)),
                )
        self.send_json({"ok": True, "updatedAt": stamp})

    @staticmethod
    def _prefs_to_settings(prefs: dict) -> dict:
        updates: dict[str, object] = {}
        if "easy" in prefs:
            updates["easy_mode"] = bool(prefs["easy"])
        if "ttsRate" in prefs:
            try:
                updates["tts_rate"] = max(0.6, min(1.3, float(prefs["ttsRate"])))
            except (TypeError, ValueError):
                pass
        if prefs.get("fontScale") in {"normal", "large"}:
            updates["font_scale"] = prefs["fontScale"]
        if "newLimit" in prefs:
            try:
                updates["new_cards_day"] = max(0, min(30, int(prefs["newLimit"])))
            except (TypeError, ValueError):
                pass
        return updates

    def save_settings(self, data: dict) -> None:
        updates: dict[str, object] = {}
        if "name" in data:
            updates["name"] = str(data["name"])[:80]
        if "weekly_goal" in data:
            try:
                updates["weekly_goal"] = max(30, min(1200, int(data["weekly_goal"])))
            except (TypeError, ValueError):
                pass
        if data.get("theme") in {"light", "dark"}:
            updates["theme"] = data["theme"]
        if "easy_mode" in data:
            updates["easy_mode"] = bool(data["easy_mode"])
        if "tts_rate" in data:
            try:
                updates["tts_rate"] = max(0.6, min(1.3, float(data["tts_rate"])))
            except (TypeError, ValueError):
                pass
        if data.get("font_scale") in {"normal", "large"}:
            updates["font_scale"] = data["font_scale"]
        if "weekly_days" in data and isinstance(data["weekly_days"], list):
            try:
                days = sorted({d for d in (int(x) for x in data["weekly_days"]) if 0 <= d <= 6})
                updates["weekly_days"] = days
            except (TypeError, ValueError):
                pass
        if "new_cards_day" in data:
            try:
                updates["new_cards_day"] = max(0, min(30, int(data["new_cards_day"])))
            except (TypeError, ValueError):
                pass
        if "focus_minutes" in data:
            try:
                updates["focus_minutes"] = max(5, min(90, int(data["focus_minutes"])))
            except (TypeError, ValueError):
                pass
        if data.get("last_view") in ALLOWED_VIEWS:
            updates["last_view"] = data["last_view"]
        if "last_hash" in data:
            last_hash = str(data["last_hash"])[:200]
            if re.fullmatch(r"#(?:/[A-Za-z0-9_\-/]*)?", last_hash):
                updates["last_hash"] = last_hash
        with connect() as conn:
            for key, value in updates.items():
                conn.execute(
                    "INSERT INTO settings(key, value) VALUES (?, ?) "
                    "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    (key, json.dumps(value, ensure_ascii=False)),
                )
            if updates.get("theme"):
                current = read_course_state(conn)
                conn.execute(
                    "UPDATE course_state SET json = ?, updated_at = ? WHERE id = 1",
                    (json.dumps({"progress": current["progress"], "srs": current["srs"],
                                 "attempts": current.get("attempts", {}),
                                 "drafts": current.get("drafts", {}),
                                 "theme": updates["theme"]}, ensure_ascii=False), now_iso()),
                )
            settings = read_settings(conn)
        self.send_json({"ok": True, "settings": settings})

    def import_backup(self, data: dict) -> None:
        """Restore a JSON backup exported from /api/backup (with a snapshot first)."""
        settings_in = data.get("settings") if isinstance(data.get("settings"), dict) else {}
        notes_in = data.get("notes") if isinstance(data.get("notes"), list) else []
        study_in = data.get("study") if isinstance(data.get("study"), list) else []
        course_in = data.get("course") if isinstance(data.get("course"), dict) else {}
        if not settings_in and not notes_in and not study_in and not course_in:
            raise ValueError("backup file looks empty or invalid")
        snapshot_db("before-import")
        with connect() as conn:
            allowed = {
                "name": lambda v: str(v)[:80],
                "weekly_goal": lambda v: max(30, min(1200, int(v))),
                "theme": lambda v: v if v in {"light", "dark"} else "light",
                "easy_mode": lambda v: bool(v),
                "tts_rate": lambda v: max(0.6, min(1.3, float(v))),
                "font_scale": lambda v: v if v in {"normal", "large"} else "normal",
                "weekly_days": lambda v: sorted({d for d in (int(x) for x in v) if 0 <= d <= 6}) if isinstance(v, list) else [1, 3, 5],
                "new_cards_day": lambda v: max(0, min(30, int(v))),
                "focus_minutes": lambda v: max(5, min(90, int(v))),
            }
            imported_settings = 0
            for key, convert in allowed.items():
                if key not in settings_in:
                    continue
                try:
                    value = convert(settings_in[key])
                except (TypeError, ValueError):
                    continue
                conn.execute(
                    "INSERT INTO settings(key, value) VALUES (?, ?) "
                    "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    (key, json.dumps(value, ensure_ascii=False)),
                )
                imported_settings += 1
            conn.execute("DELETE FROM notes")
            imported_notes = 0
            for note in notes_in:
                if not isinstance(note, dict) or not str(note.get("text") or "").strip():
                    continue
                stamp = now_iso()
                conn.execute(
                    "INSERT INTO notes(module, text, created_at, updated_at) VALUES (?, ?, ?, ?)",
                    (max(0, min(11, int(note.get("module") or 0))), str(note["text"])[:6000],
                     str(note.get("created_at") or stamp), str(note.get("updated_at") or stamp)),
                )
                imported_notes += 1
            conn.execute("DELETE FROM study_log")
            imported_days = 0
            for row in study_in:
                if not isinstance(row, dict):
                    continue
                try:
                    day = date.fromisoformat(str(row.get("day") or ""))
                    seconds = max(0, int(row.get("seconds") or 0))
                except (TypeError, ValueError):
                    continue
                conn.execute(
                    "INSERT INTO study_log(day, seconds) VALUES (?, ?)",
                    (day.isoformat(), seconds),
                )
                imported_days += 1
            state = {
                "progress": course_in.get("progress") if isinstance(course_in.get("progress"), dict) else {},
                "srs": course_in.get("srs") if isinstance(course_in.get("srs"), dict) else {},
                "attempts": course_in.get("attempts") if isinstance(course_in.get("attempts"), dict) else {},
                "drafts": course_in.get("drafts") if isinstance(course_in.get("drafts"), dict) else {},
                "theme": course_in.get("theme") if course_in.get("theme") in {"light", "dark"} else "light",
            }
            conn.execute(
                "UPDATE course_state SET json = ?, updated_at = ? WHERE id = 1",
                (json.dumps(state, ensure_ascii=False), now_iso()),
            )
        self.send_json({"ok": True, "imported": {"settings": imported_settings,
                                                  "notes": imported_notes, "studyDays": imported_days}})

    def save_note(self, data: dict) -> None:
        text = str(data.get("text") or "").strip()
        if not text:
            raise ValueError("note text is empty")
        if len(text) > 6000:
            raise ValueError("note is too long")
        try:
            module = max(0, min(11, int(data.get("module") or 0)))
        except (TypeError, ValueError):
            module = 0
        note_id = data.get("id")
        stamp = now_iso()
        with connect() as conn:
            if note_id:
                row = conn.execute("SELECT id, created_at FROM notes WHERE id = ?", (int(note_id),)).fetchone()
                if not row:
                    raise ValueError("note not found")
                conn.execute(
                    "UPDATE notes SET module = ?, text = ?, updated_at = ? WHERE id = ?",
                    (module, text, stamp, int(note_id)),
                )
                note = {
                    "id": int(note_id), "module": module, "text": text,
                    "created_at": row["created_at"], "updated_at": stamp,
                }
            else:
                cur = conn.execute(
                    "INSERT INTO notes(module, text, created_at, updated_at) VALUES (?, ?, ?, ?)",
                    (module, text, stamp, stamp),
                )
                note = {
                    "id": cur.lastrowid, "module": module, "text": text,
                    "created_at": stamp, "updated_at": stamp,
                }
        self.send_json({"ok": True, "note": note})

    def open_target(self, data: dict) -> None:
        target = data.get("target")
        pdf_dir = MATERIALS_DIR if FROZEN else DIST_DIR
        mapping = {
            "pdf": pdf_dir / "b2-course.pdf",
            "anki": pdf_dir / "anki",
            "data": DATA_DIR,
            "course": DATA_DIR.parent if FROZEN else ROOT,
        }
        path = mapping.get(target)
        if not path or not path.exists():
            raise ValueError("unknown target")
        try:
            if hasattr(os, "startfile"):
                os.startfile(str(path))  # type: ignore[attr-defined]
            else:
                opener = "open" if sys.platform == "darwin" else "xdg-open"
                subprocess.Popen([opener, str(path)])
        except OSError as exc:
            raise ValueError(f"cannot open: {exc}") from exc
        self.send_json({"ok": True})


class QuietHTTPServer(ThreadingHTTPServer):
    """Threaded local server that ignores noisy client disconnects.

    Browsers routinely open speculative connections and drop them again;
    the stdlib server would otherwise print a full traceback for every one.
    """

    daemon_threads = True

    def handle_error(self, request, client_address) -> None:
        exc = sys.exc_info()[1]
        if isinstance(exc, (ConnectionResetError, ConnectionAbortedError, BrokenPipeError)):
            return
        super().handle_error(request, client_address)


def make_server() -> ThreadingHTTPServer:
    init_db()
    return QuietHTTPServer((HOST, PORT), Handler)


def state_for_injection() -> dict:
    with connect() as conn:
        return read_course_state(conn)


def wait_for_server(timeout: float = 8.0) -> bool:
    import urllib.request

    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"http://{HOST}:{PORT}/api/health", timeout=0.6) as res:
                if res.status == 200:
                    return True
        except Exception:
            time.sleep(0.15)
    return False


def server_running() -> bool:
    return wait_for_server(timeout=0.5)


if __name__ == "__main__":
    init_db()
    server = make_server()
    print(f"B2 course server: http://{HOST}:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
