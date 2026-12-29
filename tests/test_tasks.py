"""Tasks, sessions, backups and the migration from the version 1 database."""

import json
import sqlite3
import sys
import threading
import types

import pytest

from pomodoro.api import Api
from pomodoro.storage import DEFAULT_SETTINGS, SCHEMA_VERSION, Storage

FOREVER = (0, 1e12)

V1_SCHEMA = """
CREATE TABLE settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
CREATE TABLE tasks (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, created_at REAL NOT NULL);
CREATE TABLE sessions (
    id INTEGER PRIMARY KEY, task_id INTEGER REFERENCES tasks(id), phase TEXT NOT NULL,
    started_at REAL NOT NULL, ended_at REAL, seconds INTEGER DEFAULT 0, completed INTEGER DEFAULT 0);
CREATE TABLE assets (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, path TEXT NOT NULL,
    meta_json TEXT NOT NULL, active INTEGER DEFAULT 1, created_at REAL NOT NULL);
"""


@pytest.fixture
def store(tmp_path):
    return Storage(tmp_path)


def make_v1(folder):
    db = sqlite3.connect(folder / "pomodoro.db")
    db.executescript(V1_SCHEMA)
    db.execute("INSERT INTO settings VALUES ('workMinutes', '40')")
    db.executemany("INSERT INTO tasks VALUES (?, ?, ?)", [(3, "Write", 100), (5, "Unused", 200)])
    db.executemany("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?)", [
        (1, 3, "work", 100, 1600, 1500, 1),
        (2, 3, "short", 1600, 1900, 300, 1),
        (3, 3, "work", 2000, 2300, 300, 0),
        (4, None, "work", 3000, 3060, 60, 1),
        (5, 99, "work", 4000, 4010, None, None),  # its task is gone
        (6, 3, "work", 5000, None, 0, 0),  # the app was closed while it ran
    ])
    db.commit()
    db.close()


# --- tasks ---------------------------------------------------------------

def test_task_defaults_and_partial_updates(store):
    task = store.save_task({"name": "  Write ", "project": "book", "due": "2026-12-31", "estimate": 2})
    assert task.pop("createdAt") > 0
    assert task == {"id": 1, "name": "Write", "project": "book", "priority": 0, "due": "2026-12-31", "estimate": 2,
                    "doneAt": None, "snoozedUntil": None, "spentSeconds": 0}
    changed = store.save_task({"id": 1, "due": None, "priority": 1})
    assert (changed["due"], changed["priority"], changed["estimate"], changed["project"]) == (None, 1, 2, "book")
    assert store.list_tasks() == [changed]


def test_two_tasks_may_share_a_name(store):
    assert store.save_task({"name": "Laundry"})["id"] != store.save_task({"name": "Laundry"})["id"]


@pytest.mark.parametrize("bad", [
    {"name": " "}, {}, {"name": "x", "due": "2026-02-30"}, {"name": "x", "priority": 2}, {"name": "x", "priority": True},
    {"name": "x", "estimate": 0}, {"name": "x", "doneAt": "now"}, {"id": 9, "name": "x"},
])
def test_bad_tasks_are_rejected(store, bad):
    with pytest.raises(ValueError):
        store.save_task(bad)
    assert store.list_tasks() == []


def test_deleting_a_task_keeps_its_sessions(store):
    task = store.save_task({"name": "Write"})
    store.end_session(store.start_session(task["id"]), 1500, True)
    assert store.list_tasks()[0]["spentSeconds"] == 1500
    store.delete_task(task["id"])
    assert [(s["taskId"], s["seconds"]) for s in store.list_sessions(*FOREVER)] == [(None, 1500)]


# --- sessions --------------------------------------------------------------

def test_running_sessions_are_not_listed(store):
    session = store.start_session(None)
    assert store.list_sessions(*FOREVER) == []
    store.end_session(session, 59.6, False)
    [got] = store.list_sessions(*FOREVER)
    assert (got["seconds"], got["completed"], got["taskId"]) == (60, False, None)


def test_a_session_survives_a_missing_task(store):
    store.end_session(store.start_session(42), 60, True)
    assert store.list_sessions(*FOREVER)[0]["taskId"] is None


def test_sessions_by_hand(store):
    task = store.save_task({"name": "Write"})["id"]
    added = store.save_session({"taskId": None, "startedAt": 1000, "seconds": 600, "completed": True})
    assert added["endedAt"] == 1600
    store.save_session({"id": added["id"], "taskId": task, "startedAt": 1000, "seconds": 900, "completed": True})
    assert store.list_sessions(1000, 1001) == [{**added, "taskId": task, "seconds": 900, "endedAt": 1900}]
    assert store.list_sessions(0, 1000) == []  # `until` is exclusive
    for bad in ({"taskId": 9}, {"id": 77}, {"seconds": -5}):
        with pytest.raises(ValueError):
            store.save_session({"taskId": None, "startedAt": 1, "seconds": 1, "completed": True, **bad})
    store.delete_session(added["id"])
    assert store.list_sessions(*FOREVER) == []


# --- migration -------------------------------------------------------------

def test_migration_from_version_1(tmp_path):
    make_v1(tmp_path)
    s = Storage(tmp_path)
    assert s.get_settings() == {**DEFAULT_SETTINGS, "workMinutes": 40}
    tasks = {t["id"]: t for t in s.list_tasks()}
    # Old labels arrive as finished tasks, so they aren't suggested.
    assert (tasks[3]["name"], tasks[3]["createdAt"], tasks[3]["doneAt"]) == ("Write", 100, 5000)
    assert tasks[3]["spentSeconds"] == 1800
    assert tasks[5]["doneAt"] == 200
    got = [(x["id"], x["taskId"], x["seconds"], x["completed"]) for x in s.list_sessions(*FOREVER)]
    assert got == [(1, 3, 1500, True), (3, 3, 300, False), (4, None, 60, True), (5, None, 0, False)]

    # The copy still opens as version 1, breaks included.
    copy = sqlite3.connect(tmp_path / "pomodoro.db.v1.bak")
    assert copy.execute("SELECT COUNT(*) FROM sessions WHERE phase = 'short'").fetchone()[0] == 1
    copy.close()

    # Opening it again changes nothing.
    assert Storage(tmp_path).list_tasks() == s.list_tasks()


def test_a_failed_migration_leaves_version_1_untouched(tmp_path, monkeypatch):
    make_v1(tmp_path)
    monkeypatch.setattr("pomodoro.storage.MIGRATE_1_TO_2",
                        ("ALTER TABLE tasks RENAME TO tasks_v1", "INSERT INTO nowhere VALUES (1)"))
    with pytest.raises(sqlite3.OperationalError):
        Storage(tmp_path)
    monkeypatch.undo()
    assert Storage(tmp_path).list_tasks()[0]["name"] == "Write"


def test_a_database_from_a_newer_app_is_refused(tmp_path):
    db = sqlite3.connect(tmp_path / "pomodoro.db")
    db.execute(f"PRAGMA user_version = {SCHEMA_VERSION + 1}")
    db.close()
    with pytest.raises(RuntimeError, match="newer"):
        Storage(tmp_path)


# --- backup ------------------------------------------------------------------

def test_backup_restores_everything_elsewhere(tmp_path):
    a, b = Storage(tmp_path / "a"), Storage(tmp_path / "b")
    task = a.save_task({"name": "Écrire", "project": "book"})
    a.end_session(a.start_session(task["id"]), 1500, True)
    a.save_settings({"workMinutes": 40})
    b.save_task({"name": "Replaced"})
    b.save_settings({"sound": False})
    backup = json.loads(json.dumps(a.export_backup()))
    assert "spentSeconds" not in backup["tasks"][0]
    b.import_backup(backup)
    assert b.list_tasks() == a.list_tasks()
    assert b.list_sessions(*FOREVER) == a.list_sessions(*FOREVER)
    assert b.get_settings() == a.get_settings()


def damage(**changes):
    return lambda b: b.update(changes)


@pytest.mark.parametrize(("change", "message"), [
    (damage(app="other"), "not a Pixel Pomodoro"),
    (damage(version=99), "newer version"),
    (damage(version=True), "valid version"),
    (damage(settings=[]), "no settings"),
    (lambda b: b["tasks"].append(b["tasks"][0]), "same id"),
    (lambda b: b["tasks"][0].pop("due"), "due is missing"),
    (lambda b: b["sessions"][0].update(taskId=7), "not in the backup"),
    (lambda b: b["sessions"][0].update(completed=1), "bad completed"),
])
def test_a_damaged_backup_changes_nothing(store, change, message):
    task = store.save_task({"name": "Keep me"})
    store.end_session(store.start_session(task["id"]), 60, True)
    before = store.export_backup()
    backup = json.loads(json.dumps(before))
    change(backup)
    with pytest.raises(ValueError, match=message):
        store.import_backup(backup)
    after = store.export_backup()
    assert {**after, "exportedAt": 0} == {**before, "exportedAt": 0}


def test_an_import_that_fails_halfway_is_undone(store, monkeypatch):
    store.save_task({"name": "Keep me"})
    backup = store.export_backup()
    backup["tasks"][0]["name"] = "New"
    monkeypatch.setattr(store, "_put", lambda *a: (_ for _ in ()).throw(sqlite3.OperationalError("disk full")))
    with pytest.raises(sqlite3.OperationalError):
        store.import_backup(backup)
    monkeypatch.undo()
    assert [t["name"] for t in store.list_tasks()] == ["Keep me"]


# --- threads, files, log -------------------------------------------------------

def test_calls_from_many_threads_lose_nothing(store):
    task = store.save_task({"name": "Shared"})["id"]
    errors = []

    def work(n):
        try:
            for i in range(15):
                store.save_task({"name": f"T{n}-{i}"})
                store.end_session(store.start_session(task), 10, True)
                store.list_tasks()
        except Exception as e:  # noqa: BLE001 - reported by the assert below
            errors.append(e)

    threads = [threading.Thread(target=work, args=(n,)) for n in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert errors == []
    tasks = store.list_tasks()
    assert len(tasks) == 121
    assert tasks[0]["spentSeconds"] == 8 * 15 * 10


@pytest.mark.parametrize("wrap", [str, lambda p: (str(p),)])  # pywebview backends return either
def test_save_file_writes_where_the_user_chose(store, tmp_path, monkeypatch, wrap):
    monkeypatch.setitem(sys.modules, "webview", types.SimpleNamespace(SAVE_DIALOG=30))
    api = Api(store)
    answers = iter([None, wrap(tmp_path / "out.csv")])
    api._window = types.SimpleNamespace(create_file_dialog=lambda kind, save_filename: next(answers))
    assert api.save_file("x.csv", "text/csv", "a\r\né") is False
    assert api.save_file("x.csv", "text/csv", "a\r\né") is True
    assert (tmp_path / "out.csv").read_bytes() == "a\r\né".encode()


def test_the_api_covers_the_whole_contract():
    names = ["get_state", "save_settings", "list_tasks", "save_task", "delete_task", "start_session", "end_session",
             "list_sessions", "save_session", "delete_session", "export_backup", "import_backup", "save_file",
             "log_error", "get_log", "toggle_fullscreen", "quit"]
    assert [n for n in names if not callable(getattr(Api, n, None))] == []


def test_error_log_survives_a_restart_and_stays_small(store, tmp_path):
    assert store.get_log() == ""
    store.log_error("page crashed: é")
    assert "page crashed: é" in Storage(tmp_path).get_log()
    for _ in range(40):
        store.log_error("x" * 20_000)
    assert len(store.get_log()) < 600_000
