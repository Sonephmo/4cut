from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw


def compose_strip_4x6(selected_paths: list[Path], output_path: Path, strip_size: tuple[int, int]) -> Path:
    width, height = strip_size
    canvas = Image.new("RGB", (width, height), "#FFFFFF")
    draw = ImageDraw.Draw(canvas)
    margin = 50
    gutter = 30
    slot_w = width - margin * 2
    slot_h = (height - margin * 2 - gutter * 3) // 4
    y = margin
    for path in selected_paths[:4]:
        img = Image.open(path).convert("RGB").resize((slot_w, slot_h))
        canvas.paste(img, (margin, y))
        draw.rectangle((margin, y, margin + slot_w, y + slot_h), outline="#D5DDEB", width=2)
        y += slot_h + gutter
    canvas.save(output_path, "JPEG", quality=96)
    return output_path

