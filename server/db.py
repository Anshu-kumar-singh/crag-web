import json
import os
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path

# DATA_DIR lets Docker keep the database in a volume; locally it defaults to the server folder
BASE_DIR = Path(os.getenv("DATA_DIR") or Path(__file__).parent)
DB_PATH = BASE_DIR / "chat.db"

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
            CREATE TABLE IF NOT EXISTS users (
                id            INTEGER PRIMARY KEY AUTOINCREMENT,
                email         TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at    TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS threads (
                id         TEXT PRIMARY KEY,
                user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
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
            CREATE TABLE IF NOT EXISTS memories (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                fact       TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_memories_user ON memories(user_id, id);
            """
        )
        # Older chat.db files (before login) have no user_id column: add it.
        cols = [r["name"] for r in c.execute("PRAGMA table_info(threads)")]
        if "user_id" not in cols:
            c.execute("ALTER TABLE threads ADD COLUMN user_id INTEGER")
        c.execute("CREATE INDEX IF NOT EXISTS idx_threads_user ON threads(user_id, updated_at)")


# ---------- Users ----------

def create_user(email, password_hash):
    """Returns the new user, or None if the email is already registered."""
    now = _now()
    try:
        with _conn() as c:
            cur = c.execute(
                "INSERT INTO users (email, password_hash, created_at) VALUES (?,?,?)",
                (email, password_hash, now),
            )
        return {"id": cur.lastrowid, "email": email}
    except sqlite3.IntegrityError:
        return None


def get_user_by_email(email):
    with _conn() as c:
        row = c.execute(
            "SELECT id, email, password_hash FROM users WHERE email = ?", (email,)
        ).fetchone()
    return dict(row) if row else None


def get_user(user_id):
    with _conn() as c:
        row = c.execute("SELECT id, email FROM users WHERE id = ?", (user_id,)).fetchone()
    return dict(row) if row else None


# ---------- Threads (always scoped to one user) ----------

def create_thread(user_id, title="New chat"):
    tid = uuid.uuid4().hex
    now = _now()
    with _conn() as c:
        c.execute(
            "INSERT INTO threads (id, user_id, title, created_at, updated_at) VALUES (?,?,?,?,?)",
            (tid, user_id, title, now, now),
        )
    return {"id": tid, "title": title, "created_at": now, "updated_at": now}


def list_threads(user_id):
    with _conn() as c:
        rows = c.execute(
            "SELECT id, title, created_at, updated_at FROM threads "
            "WHERE user_id = ? ORDER BY updated_at DESC",
            (user_id,),
        ).fetchall()
    return [dict(r) for r in rows]


def get_thread(thread_id, user_id):
    with _conn() as c:
        row = c.execute(
            "SELECT id, title, created_at, updated_at FROM threads WHERE id = ? AND user_id = ?",
            (thread_id, user_id),
        ).fetchone()
    return dict(row) if row else None


def rename_thread(thread_id, user_id, title):
    with _conn() as c:
        c.execute(
            "UPDATE threads SET title = ? WHERE id = ? AND user_id = ?",
            (title, thread_id, user_id),
        )


def delete_thread(thread_id, user_id):
    with _conn() as c:
        c.execute("DELETE FROM threads WHERE id = ? AND user_id = ?", (thread_id, user_id))


# ---------- Messages (callers check thread ownership first) ----------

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


# ---------- Long-term memory (facts about the user, shared by all their chats) ----------

MAX_MEMORIES = 50


def list_memories(user_id):
    with _conn() as c:
        rows = c.execute(
            "SELECT id, fact, created_at FROM memories WHERE user_id = ? ORDER BY id DESC",
            (user_id,),
        ).fetchall()
    return [dict(r) for r in rows]  # newest first


def add_memories(user_id, facts):
    """Saves new facts, skipping duplicates and respecting the cap. Returns how many were added."""
    existing = {m["fact"].strip().lower() for m in list_memories(user_id)}
    room = MAX_MEMORIES - len(existing)
    added = 0
    now = _now()
    with _conn() as c:
        for f in facts:
            f = (f or "").strip()[:200]
            if not f or f.lower() in existing or added >= room:
                continue
            c.execute(
                "INSERT INTO memories (user_id, fact, created_at) VALUES (?,?,?)", (user_id, f, now)
            )
            existing.add(f.lower())
            added += 1
    return added


def delete_memory(memory_id, user_id):
    with _conn() as c:
        c.execute("DELETE FROM memories WHERE id = ? AND user_id = ?", (memory_id, user_id))


def clear_memories(user_id):
    with _conn() as c:
        c.execute("DELETE FROM memories WHERE user_id = ?", (user_id,))