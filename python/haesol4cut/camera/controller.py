from __future__ import annotations

from datetime import datetime
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from haesol4cut.config import CONFIG

try:
    import cv2  # type: ignore
except Exception:
    cv2 = None


class CameraController:
    def __init__(self) -> None:
        self.camera_index = CONFIG.camera_index

    def capture(self, output_path: Path, shot_number: int) -> Path:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        if cv2 is not None:
            cap = cv2.VideoCapture(self.camera_index)
            ok, frame = cap.read()
            cap.release()
            if ok and frame is not None:
                cv2.imwrite(str(output_path), frame)
                return output_path
        self._create_placeholder(output_path, shot_number)
        return output_path

    def _create_placeholder(self, output_path: Path, shot_number: int) -> None:
        img = Image.new("RGB", (1280, 960), "#1A2F5F")
        draw = ImageDraw.Draw(img)
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        lines = [f"HAESOL 4CUT - SHOT {shot_number}", now, "No camera signal"]
        y = 360
        for text in lines:
            draw.text((220, y), text, fill="#FFFFFF", font=ImageFont.load_default())
            y += 42
        img.save(output_path, "JPEG", quality=95)

