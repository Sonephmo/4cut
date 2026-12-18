from __future__ import annotations

import tkinter as tk

from haesol4cut.ui.base import BaseScreen


class QuantityScreen(BaseScreen):
    def __init__(self, parent: tk.Misc, app) -> None:
        super().__init__(parent, app)
        self.quantity = tk.IntVar(value=1)
        self.heading("출력 수량을 선택하세요").pack(pady=40)
        wrap = tk.Frame(self, bg="#0B1A3A")
        wrap.pack(pady=20)
        for count in [1, 2, 3, 4]:
            tk.Radiobutton(
                wrap,
                text=f"{count}장",
                value=count,
                variable=self.quantity,
                font=("Malgun Gothic", 22, "bold"),
                bg="#123066",
                fg="#FFFFFF",
                selectcolor="#1E4C9A",
                activebackground="#123066",
                activeforeground="#FFFFFF",
                indicatoron=False,
                width=8,
                pady=18,
            ).pack(side="left", padx=12)
        action_wrap = tk.Frame(self, bg="#0B1A3A")
        action_wrap.pack(pady=40)
        self.button("이전", lambda: self.app.show("frame_select")).pack(in_=action_wrap, side="left", padx=20)
        self.button("촬영 시작", self.start_capture).pack(in_=action_wrap, side="left", padx=20)

    def on_show(self) -> None:
        self.quantity.set(self.app.state_obj.quantity)

    def start_capture(self) -> None:
        self.app.state_obj.quantity = self.quantity.get()
        self.app.show("capture")

