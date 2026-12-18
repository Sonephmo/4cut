from __future__ import annotations

import tkinter as tk
from datetime import datetime
from pathlib import Path

from haesol4cut.camera.controller import CameraController
from haesol4cut.config import CONFIG
from haesol4cut.ui.base import BaseScreen


class CaptureScreen(BaseScreen):
    def __init__(self, parent: tk.Misc, app) -> None:
        super().__init__(parent, app)
        self.camera = CameraController()
        self.current_index = 0
        self.countdown_remaining = CONFIG.capture_countdown_seconds
        self.status = tk.StringVar(value="")
        self.timer = tk.StringVar(value="")
        self.heading("촬영 준비").pack(pady=30)
        tk.Label(self, textvariable=self.status, font=("Malgun Gothic", 28), fg="#FFFFFF", bg="#0B1A3A").pack(pady=20)
        tk.Label(self, textvariable=self.timer, font=("Malgun Gothic", 80, "bold"), fg="#F2C14E", bg="#0B1A3A").pack(pady=20)
        tk.Label(
            self,
            text="총 10장을 자동으로 촬영합니다",
            font=("Malgun Gothic", 18),
            fg="#D3DEFF",
            bg="#0B1A3A",
        ).pack(pady=20)

    def on_show(self) -> None:
        self.current_index = 0
        self.countdown_remaining = CONFIG.capture_countdown_seconds
        session_name = datetime.now().strftime("%Y%m%d_%H%M%S")
        self.app.state_obj.session_dir = Path(CONFIG.outputs_dir, session_name)
        self.app.state_obj.session_dir.mkdir(parents=True, exist_ok=True)
        self.app.state_obj.captured_paths = []
        self.status.set("촬영을 시작합니다")
        self.after(900, self.tick)

    def tick(self) -> None:
        if self.current_index >= CONFIG.capture_count:
            self.status.set("촬영이 완료되었습니다")
            self.timer.set("")
            self.after(600, lambda: self.app.show("select"))
            return
        if self.countdown_remaining > 0:
            self.status.set(f"{self.current_index + 1} / {CONFIG.capture_count} 번째 촬영")
            self.timer.set(str(self.countdown_remaining))
            self.countdown_remaining -= 1
            self.after(1000, self.tick)
            return
        output_path = Path(self.app.state_obj.session_dir, f"capture_{self.current_index + 1:02d}.jpg")
        captured = self.camera.capture(output_path, self.current_index + 1)
        self.app.state_obj.captured_paths.append(captured)
        self.current_index += 1
        self.countdown_remaining = CONFIG.capture_countdown_seconds
        self.timer.set("찰칵!")
        self.after(500, self.tick)

