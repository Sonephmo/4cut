from __future__ import annotations

import tkinter as tk

from haesol4cut.ui.base import BaseScreen


FRAME_OPTIONS = [
    ("welcome", "환영형"),
    ("graduation", "졸업 미리보기형"),
    ("landmark", "학교 랜드마크형"),
    ("mascot", "마스코트 인터랙션형"),
]


class FrameSelectScreen(BaseScreen):
    def __init__(self, parent: tk.Misc, app) -> None:
        super().__init__(parent, app)
        self.selected = tk.StringVar(value="welcome")
        self.heading("프레임을 선택하세요").pack(pady=40)
        option_wrap = tk.Frame(self, bg="#0B1A3A")
        option_wrap.pack(pady=40)
        for value, title in FRAME_OPTIONS:
            tk.Radiobutton(
                option_wrap,
                text=title,
                value=value,
                variable=self.selected,
                font=("Malgun Gothic", 18),
                bg="#123066",
                fg="#FFFFFF",
                selectcolor="#1E4C9A",
                activebackground="#123066",
                activeforeground="#FFFFFF",
                indicatoron=False,
                width=20,
                pady=18,
            ).pack(pady=10)
        action_wrap = tk.Frame(self, bg="#0B1A3A")
        action_wrap.pack(pady=20)
        self.button("이전", lambda: self.app.show("start")).pack(in_=action_wrap, side="left", padx=20)
        self.button("다음", self.next).pack(in_=action_wrap, side="left", padx=20)

    def on_show(self) -> None:
        self.selected.set(self.app.state_obj.frame_name)

    def next(self) -> None:
        self.app.state_obj.frame_name = self.selected.get()
        self.app.show("quantity")

