from __future__ import annotations

import os
import platform
from datetime import datetime
from pathlib import Path

from PIL import Image

from haesol4cut.config import CONFIG


def print_image(image_path: Path, copies: int) -> None:
    if not CONFIG.print_enabled:
        return
    if platform.system() == "Windows":
        for _ in range(max(1, copies)):
            _print_windows(image_path)
    else:
        for _ in range(max(1, copies)):
            _save_print_copy(image_path)


def _print_windows(image_path: Path) -> None:
    try:
        os.startfile(str(image_path), "print")  # type: ignore[attr-defined]
    except Exception:
        _save_print_copy(image_path)


def _save_print_copy(image_path: Path) -> None:
    out_dir = Path("outputs/print_jobs")
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    target = Path(out_dir, f"{image_path.stem}_printcopy_{stamp}.jpg")
    Image.open(image_path).save(target, "JPEG", quality=95)
