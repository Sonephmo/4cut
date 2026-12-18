from __future__ import annotations

import tkinter as tk
from pathlib import Path

from PIL import Image, ImageTk

from haesol4cut.ui.base import BaseScreen


class CompleteScreen(BaseScreen):
    def __init__(self, parent: tk.Misc, app) -> None:
        super().__init__(parent, app)
        self.qr_image = None
        self.heading("촬영이 완료되었습니다").pack(pady=40)
        self.url_var = tk.StringVar(value="")
        self.info = tk.Label(self, textvariable=self.url_var, font=("Malgun Gothic", 14), fg="#EAF1FF", bg="#0B1A3A")
        self.info.pack(pady=10)
        self.qr_label = tk.Label(self, bg="#0B1A3A")
        self.qr_label.pack(pady=20)
        self.button("처음으로", lambda: self.app.show("start")).pack(pady=30)

    def on_show(self) -> None:
        self.url_var.set(f"갤러리 URL: {self.app.state_obj.gallery_url}")
        qr_path = self.app.state_obj.qr_path
        if qr_path and Path(qr_path).exists():
            img = Image.open(qr_path).convert("RGB")
            img.thumbnail((280, 280))
            self.qr_image = ImageTk.PhotoImage(img)
            self.qr_label.configure(image=self.qr_image)
        else:
            self.qr_label.configure(image="", text="QR 생성 실패", fg="#FFFFFF")

