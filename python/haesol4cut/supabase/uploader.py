from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

from haesol4cut.config import CONFIG

try:
    from supabase import create_client  # type: ignore
except Exception:
    create_client = None


class Uploader:
    def __init__(self) -> None:
        self.url = CONFIG.supabase_url
        self.key = CONFIG.supabase_key
        self.bucket = CONFIG.supabase_bucket
        self.table = CONFIG.supabase_table

    def upload_session(self, session_id: str, files: list[Path], metadata: dict) -> str:
        gallery_url = f"{CONFIG.web_base_url.rstrip('/')}/photo/{session_id}"
        payload = {
            "session_id": session_id,
            "url": gallery_url,
            "metadata": metadata,
            "files": [str(p) for p in files],
            "created_at": datetime.utcnow().isoformat(),
        }
        if self.url and self.key and create_client is not None:
            try:
                client = create_client(self.url, self.key)
                for path in files:
                    with path.open("rb") as fp:
                        remote = f"{session_id}/{path.name}"
                        client.storage.from_(self.bucket).upload(remote, fp, {"content-type": "image/jpeg"})
                client.table(self.table).insert(payload).execute()
                return gallery_url
            except Exception:
                self._enqueue(payload)
                return gallery_url
        self._save_local_gallery(session_id, payload, files)
        self._enqueue(payload)
        return gallery_url

    def _enqueue(self, payload: dict) -> None:
        CONFIG.queue_dir.mkdir(parents=True, exist_ok=True)
        queue_file = Path(CONFIG.queue_dir, "upload_queue.jsonl")
        with queue_file.open("a", encoding="utf-8") as fp:
            fp.write(json.dumps(payload, ensure_ascii=False) + "\n")

    def _save_local_gallery(self, session_id: str, payload: dict, files: list[Path]) -> None:
        target_dir = Path(CONFIG.local_gallery_dir, session_id)
        target_dir.mkdir(parents=True, exist_ok=True)
        for file_path in files:
            copied = Path(target_dir, file_path.name)
            copied.write_bytes(file_path.read_bytes())
        Path(target_dir, "metadata.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

