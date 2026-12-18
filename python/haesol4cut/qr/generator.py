from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

try:
    import qrcode  # type: ignore
except Exception:
    qrcode = None


def generate_qr_image(url: str, output_path: Path) -> Path:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    if qrcode is not None:
        img = qrcode.make(url)
        img.save(output_path)
        return output_path
    canvas = Image.new("RGB", (420, 420), "#FFFFFF")
    draw = ImageDraw.Draw(canvas)
    draw.rectangle((40, 40, 380, 380), outline="#111111", width=6)
    draw.text((60, 190), "QR MODULE MISSING", fill="#111111", font=ImageFont.load_default())
    draw.text((40, 395), url[:50], fill="#111111", font=ImageFont.load_default())
    canvas.save(output_path, "PNG")
    return output_path

