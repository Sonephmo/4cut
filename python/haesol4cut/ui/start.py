from __future__ import annotations

import tkinter as tk

from haesol4cut.ui.base import BaseScreen


class StartScreen(BaseScreen):
    def __init__(self, parent: tk.Misc, app) -> None:
        super().__init__(parent, app)
        self.heading("해솔네컷").pack(pady=80)
        tk.Label(
            self,
            text="Welcome CHA!\n터치해서 촬영을 시작하세요",
            font=("Malgun Gothic", 22),
            fg="#EAF1FF",
            bg="#0B1A3A",
            justify="center",
        ).pack(pady=20)
        self.button("시작하기", self.start).pack(pady=40)

    def start(self) -> None:
        self.app.state_obj.reset()
        self.app.show("frame_select")

