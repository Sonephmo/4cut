from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

try:
    from dotenv import load_dotenv
except Exception:
    load_dotenv = None

if load_dotenv is not None:
    load_dotenv()


@dataclass(frozen=True)
class AppConfig:
    app_name: str = "해솔네컷"
    capture_count: int = 10
    required_selection_count: int = 4
    capture_countdown_seconds: int = 8
    strip_size: tuple[int, int] = (1200, 1800)
    outputs_dir: Path = Path("outputs")
    queue_dir: Path = Path("outputs/queue")
    local_gallery_dir: Path = Path("outputs/gallery")
    web_base_url: str = os.getenv("WEB_BASE_URL", "https://domain")
    supabase_url: str = os.getenv("SUPABASE_URL", "")
    supabase_key: str = os.getenv("SUPABASE_KEY", "")
    supabase_bucket: str = os.getenv("SUPABASE_BUCKET", "haesol4cut")
    supabase_table: str = os.getenv("SUPABASE_TABLE", "photo_sessions")
    print_enabled: bool = os.getenv("PRINT_ENABLED", "true").lower() == "true"
    camera_index: int = int(os.getenv("CAMERA_INDEX", "0"))


CONFIG = AppConfig()
