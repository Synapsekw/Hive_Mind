"""Local pilot hook. The only output is a scoped event file. No network or transcript access."""
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile


def record(event):
    root = Path(event.get("cwd") or ".").resolve()
    if not re.fullmatch(r"(codex|cowork)-[0-9a-f-]{36}", root.name):
        return
    marker = root / ".hive-pilot"
    if marker.is_symlink() or not marker.is_file() or marker.read_text() != root.name.split("-", 1)[1]:
        return
    session = event.get("session_id")
    if not session:
        return
    os.umask(0o077)
    source = root / ".hook-source"
    fingerprint = hashlib.sha256(session.encode()).hexdigest()
    kind = event.get("hook_event_name")
    if kind == "UserPromptSubmit" and not source.exists():
        with source.open("x") as out:
            out.write(fingerprint)
    if not source.is_file() or source.is_symlink() or source.read_text() != fingerprint:
        return
    current = root / ".turn"
    if current.is_symlink():
        return
    number, turn = json.loads(current.read_text()) if current.exists() else (0, None)
    key = event.get("turn_id")
    if kind == "UserPromptSubmit":
        if not key or turn != key:
            number += 1
        turn = key
        atomic(current, json.dumps([number, turn]))
        field, value = "prompt", event.get("prompt")
    elif kind == "Stop":
        field, value = "reply", event.get("last_assistant_message")
    elif kind in ("Interrupt", "StopFailure"):
        field, value = "interrupt", kind
    else:
        return
    if not number or not value or (turn and turn != key):
        return
    target = root / f"{number:03d}.{field}.txt"
    if not target.exists():
        atomic(target, value)


def atomic(path, value):
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, prefix=".", delete=False) as out:
        out.write(value)
    os.replace(out.name, path)


if __name__ == "__main__":
    record(json.load(sys.stdin))
