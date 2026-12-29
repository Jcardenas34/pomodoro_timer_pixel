"""SQLite persistence and on-disk asset store."""

from __future__ import annotations

import json
import logging
import os
import sqlite3
import sys
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from logging.handlers import RotatingFileHandler
from pathlib import Path

from .backup import BACKUP_VERSION, check_backup, check_session, check_task

DEFAULT_SETTINGS = {
    "frameColor": "#000000",
    "frameWidth": 6,
    "workMinutes": 25,
    "shortMinutes": 5,
    "longMinutes": 15,
    "longEvery": 4,
    "presets": [
        {"id": "work", "name": "Work", "minutes": 30, "breaks": True},
        {"id": "coffee", "name": "Coffee", "minutes": 7, "breaks": False},
    ],
    "preset": "focus",
    "autoStartBreaks": True,
    "autoStartWork": False,
    "sound": True,
    "background": "builtin:fuji",
    "sprite": "builtin:juan-sidepart",
    "mustache": True,
    "reminderOn": False,
    "reminderTime": "08:30",
}

SCHEMA_VERSION = 2

# Unchanged since version 1.
COMMON_TABLES = (
    "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL)",
    """CREATE TABLE IF NOT EXISTS assets (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, path TEXT NOT NULL,
        meta_json TEXT NOT NULL, active INTEGER DEFAULT 1, created_at REAL NOT NULL)""",
)
# Times are epoch seconds; due is a local "YYYY-MM-DD".
WORK_TABLES = (
    """CREATE TABLE tasks (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, project TEXT, priority INTEGER NOT NULL DEFAULT 0,
        due TEXT, estimate INTEGER, created_at REAL NOT NULL, done_at REAL, snoozed_until REAL)""",
    """CREATE TABLE sessions (
        id INTEGER PRIMARY KEY, task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
        started_at REAL NOT NULL, ended_at REAL, seconds INTEGER NOT NULL DEFAULT 0,
        completed INTEGER NOT NULL DEFAULT 0)""",
    "CREATE INDEX sessions_by_start ON sessions(started_at)",
    "CREATE INDEX sessions_by_task ON sessions(task_id)",
)
# Version 1 knew tasks only as labels on sessions, so they arrive as finished: they were never
# a to-do list. Break sessions are dropped; the copy made before the migration still has them.
MIGRATE_1_TO_2 = (
    "ALTER TABLE tasks RENAME TO tasks_v1",
    "ALTER TABLE sessions RENAME TO sessions_v1",
    *WORK_TABLES,
    """INSERT INTO tasks (id, name, created_at, done_at)
       SELECT t.id, t.name, t.created_at,
              COALESCE((SELECT MAX(COALESCE(s.ended_at, s.started_at)) FROM sessions_v1 s WHERE s.task_id = t.id),
                       t.created_at)
       FROM tasks_v1 t""",
    """INSERT INTO sessions (id, task_id, started_at, ended_at, seconds, completed)
       SELECT id, CASE WHEN task_id IN (SELECT id FROM tasks) THEN task_id END,
              started_at, ended_at, MAX(0, COALESCE(seconds, 0)), COALESCE(completed, 0) != 0
       FROM sessions_v1 WHERE phase = 'work'""",
    "DROP TABLE sessions_v1",
    "DROP TABLE tasks_v1",
)

TASK_COLUMNS = {  # field name -> column
    "id": "id", "name": "name", "project": "project", "priority": "priority", "due": "due", "estimate": "estimate",
    "createdAt": "created_at", "doneAt": "done_at", "snoozedUntil": "snoozed_until",
}
SESSION_COLUMNS = {
    "id": "id", "taskId": "task_id", "startedAt": "started_at", "endedAt": "ended_at",
    "seconds": "seconds", "completed": "completed",
}


def default_data_dir() -> Path:
    if sys.platform == "win32":
        base = Path(os.environ.get("APPDATA", Path.home() / "AppData" / "Roaming"))
    else:
        base = Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local" / "share"))
    return base / "PixelPomodoro"


def _select(columns: dict[str, str], table: str) -> str:
    return "SELECT " + ", ".join(f"{col} AS {field}" for field, col in columns.items()) + f" FROM {table}"


def _session(row: sqlite3.Row) -> dict:
    return {**dict(row), "completed": bool(row["completed"])}


class Storage:
    """All methods may be called from any thread: pywebview runs each API call on a worker thread."""

    def __init__(self, data_dir: Path | None = None) -> None:
        self.data_dir = Path(data_dir or default_data_dir())
        self.asset_dir = self.data_dir / "assets"
        self.asset_dir.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        # Transactions are explicit (see _write), so a migration can include its CREATE TABLEs.
        self.db = sqlite3.connect(self.data_dir / "pomodoro.db", check_same_thread=False, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self._open_log()
        self._migrate()
        self.db.execute("PRAGMA foreign_keys = ON")

    @contextmanager
    def _write(self) -> Iterator[None]:
        """One transaction: everything inside is saved, or nothing is."""
        with self.lock:
            self.db.execute("BEGIN IMMEDIATE")
            try:
                yield
                self.db.execute("COMMIT")
            except BaseException:
                self.db.execute("ROLLBACK")
                raise

    def _rows(self, sql: str, args: tuple = ()) -> list[sqlite3.Row]:
        with self.lock:
            return self.db.execute(sql, args).fetchall()

    # --- schema ---------------------------------------------------------
    def _migrate(self) -> None:
        version = self.db.execute("PRAGMA user_version").fetchone()[0]
        if version > SCHEMA_VERSION:
            raise RuntimeError(f"{self.data_dir / 'pomodoro.db'} was written by a newer version of Pixel Pomodoro")
        if version == SCHEMA_VERSION:
            return
        # Version 1 didn't set user_version, so tell it apart from a new file by its tables.
        is_v1 = bool(self._rows("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sessions'"))
        if is_v1:
            self._copy_database("pomodoro.db.v1.bak")
        with self._write():
            for sql in (*COMMON_TABLES, *(MIGRATE_1_TO_2 if is_v1 else WORK_TABLES)):
                self.db.execute(sql)
            self.db.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")

    def _copy_database(self, name: str) -> None:
        target = self.data_dir / name
        if target.exists():
            return  # from an attempt that didn't finish; the first copy is the safest one
        partial = target.with_name(name + ".part")
        partial.unlink(missing_ok=True)
        copy = sqlite3.connect(partial)
        try:
            self.db.backup(copy)
        finally:
            copy.close()
        partial.replace(target)

    # --- settings -------------------------------------------------------
    def get_settings(self) -> dict:
        stored = {r["key"]: json.loads(r["value_json"]) for r in self._rows("SELECT key, value_json FROM settings")}
        return {**DEFAULT_SETTINGS, **stored}

    def save_settings(self, values: dict) -> dict:
        with self._write():
            self._put_settings(values)
        return self.get_settings()

    def _put_settings(self, values: dict) -> None:
        for key, value in values.items():
            if key in DEFAULT_SETTINGS:
                self.db.execute(
                    "INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)", (key, json.dumps(value))
                )

    # --- tasks ----------------------------------------------------------
    def _put(self, table: str, columns: dict[str, str], row: dict) -> None:
        """Insert the row, or update every column if its id exists."""
        cols = list(columns.values())
        updates = ", ".join(f"{c} = excluded.{c}" for c in cols if c != "id")
        self.db.execute(
            f"INSERT INTO {table} ({', '.join(cols)}) VALUES ({', '.join('?' * len(cols))}) "
            f"ON CONFLICT(id) DO UPDATE SET {updates}",
            [row[field] for field in columns],
        )

    def _next_id(self, table: str) -> int:
        return self.db.execute(f"SELECT COALESCE(MAX(id), 0) + 1 FROM {table}").fetchone()[0]

    def _task(self, task_id: int | None) -> dict | None:
        rows = self._rows(_select(TASK_COLUMNS, "tasks") + " WHERE id = ?", (task_id,))
        return dict(rows[0]) if rows else None

    def _with_spent(self, tasks: list[dict]) -> list[dict]:
        spent = dict(self._rows("SELECT task_id, SUM(seconds) FROM sessions WHERE task_id IS NOT NULL GROUP BY task_id"))
        return [{**t, "spentSeconds": spent.get(t["id"], 0)} for t in tasks]

    def list_tasks(self) -> list[dict]:
        with self.lock:
            return self._with_spent([dict(r) for r in self._rows(_select(TASK_COLUMNS, "tasks") + " ORDER BY id")])

    def save_task(self, values: dict) -> dict:
        """Fields left out keep their value; None clears them."""
        with self._write():
            if "id" in values:
                task = self._task(values["id"])
                if task is None:
                    raise ValueError(f"No task with id {values['id']}")
            else:
                task = {"id": self._next_id("tasks"), "name": "", "project": None, "priority": 0, "due": None,
                        "estimate": None, "createdAt": time.time(), "doneAt": None, "snoozedUntil": None}
            for field in ("name", "project", "priority", "due", "estimate", "doneAt", "snoozedUntil"):
                if field in values:
                    task[field] = values[field]
            if isinstance(task["name"], str):
                task["name"] = task["name"].strip()
            if isinstance(task["project"], str):
                task["project"] = task["project"].strip() or None
            task = check_task(task)
            self._put("tasks", TASK_COLUMNS, task)
            return self._with_spent([task])[0]

    def delete_task(self, task_id: int) -> None:
        with self._write():
            self.db.execute("DELETE FROM tasks WHERE id = ?", (task_id,))  # its sessions get task_id NULL

    # --- sessions -------------------------------------------------------
    def start_session(self, task_id: int | None) -> int:
        with self._write():
            # The task may just have been deleted; that must not lose the session.
            known = task_id if self._task(task_id) else None
            cur = self.db.execute("INSERT INTO sessions (task_id, started_at) VALUES (?, ?)", (known, time.time()))
            return cur.lastrowid

    def end_session(self, session_id: int, seconds: float, completed: bool) -> None:
        with self._write():
            self.db.execute(
                "UPDATE sessions SET ended_at = ?, seconds = ?, completed = ? WHERE id = ?",
                (time.time(), max(0, round(seconds)), int(completed), session_id),
            )

    def list_sessions(self, since: float, until: float) -> list[dict]:
        sql = " WHERE ended_at IS NOT NULL AND started_at >= ? AND started_at < ? ORDER BY started_at, id"
        return [_session(r) for r in self._rows(_select(SESSION_COLUMNS, "sessions") + sql, (since, until))]

    def save_session(self, values: dict) -> dict:
        with self._write():
            session_id = values.get("id")
            if session_id is None:
                session_id = self._next_id("sessions")
            elif not self.db.execute("SELECT 1 FROM sessions WHERE id = ?", (session_id,)).fetchone():
                raise ValueError(f"No session with id {session_id}")
            if values["taskId"] is not None and self._task(values["taskId"]) is None:
                raise ValueError(f"No task with id {values['taskId']}")
            seconds = round(values["seconds"])
            session = check_session({**values, "id": session_id, "seconds": seconds,
                                     "endedAt": values["startedAt"] + seconds})
            self._put("sessions", SESSION_COLUMNS, session)
            return session

    def delete_session(self, session_id: int) -> None:
        with self._write():
            self.db.execute("DELETE FROM sessions WHERE id = ?", (session_id,))

    # --- backup ---------------------------------------------------------
    def export_backup(self) -> dict:
        with self.lock:
            return {
                "app": "pixel-pomodoro",
                "version": BACKUP_VERSION,
                "exportedAt": time.time(),
                "settings": self.get_settings(),
                "tasks": [dict(r) for r in self._rows(_select(TASK_COLUMNS, "tasks") + " ORDER BY id")],
                "sessions": [_session(r) for r in self._rows(_select(SESSION_COLUMNS, "sessions") + " ORDER BY id")],
            }

    def import_backup(self, backup: dict) -> None:
        """Replace settings, tasks and sessions. Raises ValueError and changes nothing if the backup is bad."""
        data = check_backup(backup)
        with self._write():
            for table in ("sessions", "tasks", "settings"):
                self.db.execute(f"DELETE FROM {table}")
            self._put_settings(data["settings"])
            for task in data["tasks"]:
                self._put("tasks", TASK_COLUMNS, task)
            for session in data["sessions"]:
                self._put("sessions", SESSION_COLUMNS, session)

    # --- error log ------------------------------------------------------
    def _open_log(self) -> None:
        self.log_path = self.data_dir / "pomodoro.log"
        handler = RotatingFileHandler(self.log_path, maxBytes=256_000, backupCount=1, encoding="utf-8", delay=True)
        handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
        self.log = logging.Logger("pomodoro")  # private to this instance, not in the global registry
        self.log.addHandler(handler)

    def log_error(self, message: str) -> None:
        self.log.error(message)

    def get_log(self) -> str:
        files = (self.log_path.with_name(self.log_path.name + ".1"), self.log_path)
        return "".join(f.read_text(encoding="utf-8", errors="replace") for f in files if f.exists())

    # --- assets ---------------------------------------------------------
    def put_asset(self, asset_id: str, kind: str, name: str, image, meta: dict) -> Path:
        path = self.asset_dir / f"{asset_id.replace(':', '_')}.png"
        image.save(path)
        with self._write():
            self.db.execute(
                "INSERT OR REPLACE INTO assets (id, kind, name, path, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (asset_id, kind, name, str(path), json.dumps(meta), time.time()),
            )
        return path

    def delete_asset(self, asset_id: str) -> None:
        with self._write():
            row = self.db.execute("SELECT path FROM assets WHERE id = ?", (asset_id,)).fetchone()
            if row:
                Path(row["path"]).unlink(missing_ok=True)
                self.db.execute("DELETE FROM assets WHERE id = ?", (asset_id,))

    def list_assets(self, kind: str | None = None) -> list[dict]:
        sql = "SELECT id, kind, name, path, meta_json, active FROM assets"
        args: tuple = ()
        if kind:
            sql += " WHERE kind = ?"
            args = (kind,)
        return [
            {"id": i, "kind": k, "name": n, "path": p, "meta": json.loads(m), "active": bool(a)}
            for i, k, n, p, m, a in self._rows(sql + " ORDER BY created_at", args)
        ]
