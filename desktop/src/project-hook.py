"""Private preview. Local snapshots only, no token, transcript reads or network."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import time
import uuid

ID = re.compile(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")
TYPES = set("txt md csv tsv pdf docx pptx xlsx odt html css js ts py sql json yaml yml xml svg png jpg jpeg gif webp mp3 wav mp4 mov zip rtf".split())
DIR = os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY
MAX = 50 * 1024 * 1024


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_at(parent, name, limit):
    fd = os.open(name, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW, dir_fd=parent)
    with os.fdopen(fd, "rb") as f:
        s = os.fstat(fd)
        if not stat.S_ISREG(s.st_mode) or s.st_nlink != 1 or s.st_size > limit:
            raise ValueError("Unsafe or oversized file")
        data = f.read(limit + 1)
        if len(data) != s.st_size or os.fstat(fd).st_mtime_ns != s.st_mtime_ns:
            raise ValueError("Changing file")
        return data


def put(folder, key, data):
    tmp = "." + uuid.uuid4().hex
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600, dir_fd=folder)
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    os.replace(tmp, key, src_dir_fd=folder, dst_dir_fd=folder)


def snapshot(root, out, shared, before=None):
    files = {}
    count = total = 0

    def walk(fd, prefix, depth):
        nonlocal count, total
        if depth > 6:
            raise ValueError("Too deep")
        with os.scandir(fd) as entries:
            for item in entries:
                name = item.name
                if name.startswith(".") or (shared and not prefix and name.casefold() == "cowork"):
                    continue
                count += 1
                if count > 250:
                    raise ValueError("Too many entries")
                path = prefix + name
                if item.is_dir(follow_symlinks=False):
                    child = os.open(name, DIR, dir_fd=fd)
                    try:
                        walk(child, path + "/", depth + 1)
                    finally:
                        os.close(child)
                    continue
                if (not item.is_file(follow_symlinks=False) or
                        Path(name).suffix[1:].lower() not in TYPES or
                        re.match(r"^(credentials?|secrets?|id_rsa|passwords?)(\.|$)", name, re.I)):
                    raise ValueError("Excluded entry")
                data = read_at(fd, name, MAX)
                total += len(data)
                if not data or total > 100 * 1024 * 1024:
                    raise ValueError("Size limit")
                sha = digest(data)
                if before is None:
                    files[path] = sha
                elif before.get(path) != sha:
                    put(out, sha + ".blob", data)
                    files[path] = sha

    walk(root, "", 0)
    return files


def record(event):
    cwd = event.get("cwd")
    chat, turn = event.get("session_id"), event.get("turn_id")
    kind = event.get("hook_event_name")
    if (not cwd or not ID.fullmatch(chat or "") or not ID.fullmatch(turn or "") or
            event.get("agent_id") or kind not in ("UserPromptSubmit", "Stop", "Interrupt")):
        return
    folder = Path(cwd)
    if folder != folder.resolve() or folder != Path(__file__).resolve().parent.parent:
        return
    root = os.open(folder, DIR)
    pilot = read_at(root, ".hive-pilot", 36).decode()
    shared = folder.name == "shared-" + pilot
    if not ID.fullmatch(pilot) or not (shared or folder.name == "codex-" + pilot):
        return
    out = os.open(".hive-turns", DIR, dir_fd=root)
    fcntl.flock(out, fcntl.LOCK_EX)
    start, ready = turn + ".start", turn + ".json"
    names = os.listdir(out)
    if ready in names or len(names) > 1500:
        return
    if kind == "UserPromptSubmit":
        prompt = event.get("prompt")
        if (start in names or not prompt or
                prompt.startswith("This is an app-generated request for a suggested next user message.")):
            return
        pending = [n for n in names if n.endswith(".start")]
        # Overlapping turns cannot safely claim the same working files.
        for name in pending:
            put(out, name + ".overlap", b"1")
        before = None
        if not pending:
            try:
                before = snapshot(root, out, shared)
            except (ValueError, OSError):
                pass
        put(out, start, json.dumps(dict(chat=chat, turn=turn, prompt=digest(prompt.encode()),
                                        before=before, at=time.time_ns() // 1000000)).encode())
        return
    if start not in names:
        return
    meta = json.loads(read_at(out, start, 1024 * 1024))
    if meta["chat"] != chat or meta["turn"] != turn:
        return
    before = meta.pop("before")
    reply = event.get("last_assistant_message") if kind == "Stop" else None
    meta["reply"] = digest(reply.encode()) if reply else None
    meta["files"] = {}
    meta["gap"] = True
    if before is not None and start + ".overlap" not in names and reply:
        try:
            meta["files"] = snapshot(root, out, shared, before)
            meta["gap"] = False
        except (ValueError, OSError):
            pass
    put(out, ready, json.dumps(meta).encode())
    os.unlink(start, dir_fd=out)


if __name__ == "__main__":
    os.umask(0o077)
    record(json.load(sys.stdin))
