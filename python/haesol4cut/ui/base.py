from __future__ import annotations

import tkinter as tk


class BaseScreen(tk.Frame):
    def __init__(self, parent: tk.Misc, app) -> None:
        super().__init__(parent, bg="#0B1A3A")
        self.app = app

    def heading(self, text: str) -> tk.Label:
        label = tk.Label(
            self,
            text=text,
            font=("Malgun Gothic", 36, "bold"),
            fg="#FFFFFF",
            bg="#0B1A3A",
        )
        return label

    def button(self, text: str, command) -> tk.Button:
        return tk.Button(
            self,
            text=text,
            command=command,
            font=("Malgun Gothic", 18, "bold"),
            bg="#F2C14E",
            fg="#0B1A3A",
            activebackground="#FFE39C",
            activeforeground="#0B1A3A",
            width=18,
            height=2,
            relief="flat",
            bd=0,
            cursor="hand2",
        )

