import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path

DB_PATH = Path(__file__).parent / "chat.db"


def _conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def _now():
    return datetime.now(timezone.utc).isoformat()


def init_db():
    with _conn() as c:
        c.executescript(
            """
            CREATE TABLE IF NOT EXISTS threads (
                id         TEXT PRIMARY KEY,
                title      TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS messages (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                thread_id  TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
                role       TEXT NOT NULL,
                content    TEXT NOT NULL,
                result     TEXT,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(thread_id, id);
            """
        )


def create_thread(title="New chat"):
    tid = uuid.uuid4().hex
    now = _now()
    with _conn() as c:
        c.execute(
            "INSERT INTO threads (id, title, created_at, updated_at) VALUES (?,?,?,?)",
            (tid, title, now, now),
        )
    return {"id": tid, "title": title, "created_at": now, "updated_at": now}


def list_threads():
    with _conn() as c:
        rows = c.execute(
            "SELECT id, title, created_at, updated_at FROM threads ORDER BY updated_at DESC"
        ).fetchall()
    return [dict(r) for r in rows]


def get_thread(thread_id):
    with _conn() as c:
        row = c.execute(
            "SELECT id, title, created_at, updated_at FROM threads WHERE id = ?",
            (thread_id,),
        ).fetchone()
    return dict(row) if row else None


def rename_thread(thread_id, title):
    with _conn() as c:
        c.execute("UPDATE threads SET title = ? WHERE id = ?", (title, thread_id))


def delete_thread(thread_id):
    with _conn() as c:
        c.execute("DELETE FROM threads WHERE id = ?", (thread_id,))


def add_message(thread_id, role, content, result=None):
    now = _now()
    with _conn() as c:
        c.execute(
            "INSERT INTO messages (thread_id, role, content, result, created_at) VALUES (?,?,?,?,?)",
            (thread_id, role, content, json.dumps(result) if result is not None else None, now),
        )
        c.execute("UPDATE threads SET updated_at = ? WHERE id = ?", (now, thread_id))


def get_messages(thread_id):
    with _conn() as c:
        rows = c.execute(
            "SELECT id, role, content, result, created_at FROM messages WHERE thread_id = ? ORDER BY id",
            (thread_id,),
        ).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["result"] = json.loads(d["result"]) if d["result"] else None
        out.append(d)
    return out


def count_messages(thread_id):
    with _conn() as c:
        return c.execute(
            "SELECT COUNT(*) FROM messages WHERE thread_id = ?", (thread_id,)
        ).fetchone()[0]