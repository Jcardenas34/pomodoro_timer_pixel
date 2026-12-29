"""Methods exposed to the frontend as window.pywebview.api.*"""

from __future__ import annotations

from pathlib import Path

from .assets import to_frontend
from .storage import Storage


class Api:
    def __init__(self, storage: Storage) -> None:
        # Underscored attributes are not exposed to JavaScript by pywebview.
        self._storage = storage
        self._window = None

    def get_state(self) -> dict:
        return {
            "settings": self._storage.get_settings(),
            "assets": [to_frontend(a) for a in self._storage.list_assets()],
        }

    def save_settings(self, values: dict) -> dict:
        return self._storage.save_settings(values)

    def list_tasks(self) -> list[dict]:
        return self._storage.list_tasks()

    def save_task(self, task: dict) -> dict:
        return self._storage.save_task(task)

    def delete_task(self, task_id: int) -> None:
        self._storage.delete_task(task_id)

    def start_session(self, task_id: int | None) -> int:
        return self._storage.start_session(task_id)

    def end_session(self, session_id: int, seconds: float, completed: bool) -> None:
        self._storage.end_session(session_id, seconds, completed)

    def list_sessions(self, since: float, until: float) -> list[dict]:
        return self._storage.list_sessions(since, until)

    def save_session(self, session: dict) -> dict:
        return self._storage.save_session(session)

    def delete_session(self, session_id: int) -> None:
        self._storage.delete_session(session_id)

    def export_backup(self) -> dict:
        return self._storage.export_backup()

    def import_backup(self, backup: dict) -> None:
        self._storage.import_backup(backup)

    def save_file(self, name: str, mime: str, text: str) -> bool:
        """Ask where to save; False if the user cancelled. The dialog has no use for the MIME type."""
        import webview

        kind = webview.FileDialog.SAVE if hasattr(webview, "FileDialog") else webview.SAVE_DIALOG  # pywebview 6 / 5
        chosen = self._window.create_file_dialog(kind, save_filename=name) if self._window else None
        if not chosen:
            return False
        path = chosen if isinstance(chosen, str) else chosen[0]
        Path(path).write_text(text, encoding="utf-8", newline="")
        return True

    def log_error(self, message: str) -> None:
        self._storage.log_error(message)

    def get_log(self) -> str:
        return self._storage.get_log()

    def toggle_fullscreen(self) -> None:
        if self._window:
            self._window.toggle_fullscreen()

    def quit(self) -> None:
        if self._window:
            self._window.destroy()
