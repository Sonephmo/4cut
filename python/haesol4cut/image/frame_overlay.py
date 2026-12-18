from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


FRAME_COLOR = {
    "welcome": "#2D62C5",
    "graduation": "#A67C2E",
    "landmark": "#2E8B57",
    "mascot": "#8A4FB3",
}


def apply_frame(image_path: Path, output_path: Path, frame_name: str) -> Path:
    base = Image.open(image_path).convert("RGB").resize((900, 600))
    canvas = Image.new("RGB", (960, 660), "#FFFFFF")
    canvas.paste(base, (30, 30))
    draw = ImageDraw.Draw(canvas)
    color = FRAME_COLOR.get(frame_name, "#2D62C5")
    draw.rectangle((5, 5, 955, 655), outline=color, width=14)
    draw.text((20, 620), f"HAESOL 4CUT | {frame_name}", fill=color, font=ImageFont.load_default())
    canvas.save(output_path, "JPEG", quality=95)
    return output_path

