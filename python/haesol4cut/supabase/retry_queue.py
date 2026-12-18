from __future__ import annotations

import json
from pathlib import Path

from haesol4cut.config import CONFIG
from haesol4cut.supabase.uploader import Uploader, create_client


def retry_upload_queue() -> None:
    queue_file = Path(CONFIG.queue_dir, "upload_queue.jsonl")
    if not queue_file.exists():
        print("No queue file found.")
        return
    lines = queue_file.read_text(encoding="utf-8").splitlines()
    if not lines:
        print("Queue is empty.")
        return
    if not (CONFIG.supabase_url and CONFIG.supabase_key and create_client is not None):
        print("Supabase env/config is not ready.")
        return
    client = create_client(CONFIG.supabase_url, CONFIG.supabase_key)
    uploader = Uploader()
    remain: list[str] = []
    done = 0
    for line in lines:
        item = json.loads(line)
        try:
            session_id = item["session_id"]
            files = [Path(p) for p in item.get("files", [])]
            for path in files:
                if not path.exists():
                    continue
                with path.open("rb") as fp:
                    remote = f"{session_id}/{path.name}"
                    client.storage.from_(uploader.bucket).upload(remote, fp, {"content-type": "image/jpeg"})
            client.table(uploader.table).insert(item).execute()
            done += 1
        except Exception:
            remain.append(line)
    queue_file.write_text("\n".join(remain) + ("\n" if remain else ""), encoding="utf-8")
    print(f"Retried: {len(lines)} | Uploaded: {done} | Remaining: {len(remain)}")


if __name__ == "__main__":
    retry_upload_queue()
