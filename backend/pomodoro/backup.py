"""Checks on tasks, sessions and backup files. The same rules as frontend/src/core/backup.ts."""

from __future__ import annotations

import math
import re
from datetime import date

BACKUP_VERSION = 1


def _is_int(v: object) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _is_id(v: object) -> bool:
    return _is_int(v) and v > 0


def _is_time(v: object) -> bool:
    return (_is_int(v) or isinstance(v, float)) and math.isfinite(v) and v >= 0


def _is_day(v: object) -> bool:
    if not isinstance(v, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", v):
        return False
    try:
        date.fromisoformat(v)
    except ValueError:
        return False
    return True


def _check(ok: bool, message: str) -> None:
    if not ok:
        raise ValueError(message)


def check_task(v: object, where: str = "Task") -> dict:
    """The known fields of a task, or ValueError naming the one that is wrong."""
    _check(isinstance(v, dict), f"{where} is not a task")
    fields = ("id", "name", "project", "priority", "due", "estimate", "createdAt", "doneAt", "snoozedUntil")
    for field in fields:
        _check(field in v, f"{where}: {field} is missing")
    _check(_is_id(v["id"]), f"{where}: bad id")
    _check(isinstance(v["name"], str) and bool(v["name"].strip()), f"{where}: the name is missing")
    _check(v["project"] is None or (isinstance(v["project"], str) and bool(v["project"])), f"{where}: bad project")
    _check(_is_int(v["priority"]) and v["priority"] in (-1, 0, 1), f"{where}: bad priority")
    _check(v["due"] is None or _is_day(v["due"]), f"{where}: bad due day")
    _check(v["estimate"] is None or _is_id(v["estimate"]), f"{where}: bad estimate")
    _check(_is_time(v["createdAt"]), f"{where}: bad createdAt")
    for field in ("doneAt", "snoozedUntil"):
        _check(v[field] is None or _is_time(v[field]), f"{where}: bad {field}")
    return {field: v[field] for field in fields}


def check_session(v: object, where: str = "Session") -> dict:
    _check(isinstance(v, dict), f"{where} is not a session")
    fields = ("id", "taskId", "startedAt", "endedAt", "seconds", "completed")
    for field in fields:
        _check(field in v, f"{where}: {field} is missing")
    _check(_is_id(v["id"]), f"{where}: bad id")
    _check(v["taskId"] is None or _is_id(v["taskId"]), f"{where}: bad taskId")
    _check(_is_time(v["startedAt"]), f"{where}: bad startedAt")
    _check(v["endedAt"] is None or _is_time(v["endedAt"]), f"{where}: bad endedAt")
    _check(_is_int(v["seconds"]) and v["seconds"] >= 0, f"{where}: bad seconds")
    _check(isinstance(v["completed"], bool), f"{where}: bad completed")
    return {field: v[field] for field in fields}


def check_backup(v: object) -> dict:
    """Check everything before anything is replaced."""
    _check(isinstance(v, dict) and v.get("app") == "pixel-pomodoro", "This is not a Pixel Pomodoro backup")
    _check(_is_id(v.get("version")), "The backup has no valid version")
    _check(v["version"] <= BACKUP_VERSION, "This backup is from a newer version of the app. Update the app first")
    _check(_is_time(v.get("exportedAt")), "The backup has no valid date")
    _check(isinstance(v.get("settings"), dict), "The backup has no settings")
    _check(isinstance(v.get("tasks"), list), "The backup has no task list")
    _check(isinstance(v.get("sessions"), list), "The backup has no session list")
    tasks = [check_task(t, f"Task {i}") for i, t in enumerate(v["tasks"], 1)]
    sessions = [check_session(s, f"Session {i}") for i, s in enumerate(v["sessions"], 1)]
    task_ids = {t["id"] for t in tasks}
    _check(len(task_ids) == len(tasks), "Two tasks in the backup have the same id")
    _check(len({s["id"] for s in sessions}) == len(sessions), "Two sessions in the backup have the same id")
    for i, s in enumerate(sessions, 1):
        _check(s["taskId"] is None or s["taskId"] in task_ids,
               f"Session {i} belongs to a task that is not in the backup")
    return {**v, "tasks": tasks, "sessions": sessions}
