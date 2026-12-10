"""Backup round-trip check: export -> mutate -> import -> verify (needs the server)."""

import json
import urllib.request

BASE = "http://127.0.0.1:8765"


def call(method, path, body=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=10) as res:
        return json.loads(res.read().decode("utf-8"))


backup = json.loads(urllib.request.urlopen(BASE + "/api/backup", timeout=10).read().decode("utf-8"))
original_name = (backup.get("settings") or {}).get("name", "")
print("export ok, version:", backup.get("app", {}).get("version"))

backup.setdefault("settings", {})["name"] = "BackupCheck"
backup.setdefault("notes", []).append(
    {"module": 1, "text": "backupcheck marker", "created_at": "2026-01-01T00:00:00+02:00",
     "updated_at": "2026-01-01T00:00:00+02:00"}
)
res = call("POST", "/api/backup/import", backup)
print("import:", res)
assert res.get("ok") and res["imported"]["notes"] >= 1

state = call("GET", "/api/state")
assert state["settings"]["name"] == "BackupCheck", state["settings"]
assert any("backupcheck marker" in n["text"] for n in state["notes"]), "note not restored"
print("state after import: name=BackupCheck, marker note present")

# snapshot endpoint
snap = call("POST", "/api/backup/snapshot", {})
print("snapshot:", snap)
assert snap.get("ok")

# restore the original name so the check leaves no trace
call("POST", "/api/settings", {"name": original_name})
print("backup round-trip: OK")
