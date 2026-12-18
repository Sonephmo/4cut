from __future__ import annotations

import tkinter as tk
from pathlib import Path

from PIL import Image, ImageTk

from haesol4cut.config import CONFIG
from haesol4cut.ui.base import BaseScreen


class SelectScreen(BaseScreen):
    def __init__(self, parent: tk.Misc, app) -> None:
        super().__init__(parent, app)
        self.photos: list[ImageTk.PhotoImage] = []
        self.selected: set[Path] = set()
        self.status = tk.StringVar(value="")
        self.heading("마음에 드는 4장을 선택하세요").pack(pady=20)
        self.grid_wrap = tk.Frame(self, bg="#0B1A3A")
        self.grid_wrap.pack(pady=10)
        tk.Label(self, textvariable=self.status, font=("Malgun Gothic", 16), fg="#EAF1FF", bg="#0B1A3A").pack(pady=10)
        action = tk.Frame(self, bg="#0B1A3A")
        action.pack(pady=20)
        self.button("다시 촬영", lambda: self.app.show("capture")).pack(in_=action, side="left", padx=20)
        self.next_btn = self.button("다음", self.next)
        self.next_btn.pack(in_=action, side="left", padx=20)

    def on_show(self) -> None:
        for child in self.grid_wrap.winfo_children():
            child.destroy()
        self.photos = []
        self.selected = set()
        for idx, path in enumerate(self.app.state_obj.captured_paths):
            img = Image.open(path).convert("RGB")
            img.thumbnail((160, 160))
            photo = ImageTk.PhotoImage(img)
            self.photos.append(photo)
            btn = tk.Button(
                self.grid_wrap,
                image=photo,
                relief="flat",
                bd=4,
                bg="#123066",
                activebackground="#123066",
                command=lambda p=path, b_idx=idx: self.toggle(p, b_idx),
            )
            btn.grid(row=idx // 5, column=idx % 5, padx=10, pady=10)
            btn._selected = False  # type: ignore[attr-defined]
        self.refresh_status()

    def toggle(self, path: Path, btn_index: int) -> None:
        button = self.grid_wrap.winfo_children()[btn_index]
        is_selected = getattr(button, "_selected", False)
        if is_selected:
            self.selected.discard(path)
            button.configure(highlightthickness=0)
            button._selected = False  # type: ignore[attr-defined]
        else:
            if len(self.selected) >= CONFIG.required_selection_count:
                return
            self.selected.add(path)
            button.configure(highlightthickness=4, highlightbackground="#F2C14E")
            button._selected = True  # type: ignore[attr-defined]
        self.refresh_status()

    def refresh_status(self) -> None:
        self.status.set(f"{len(self.selected)} / {CONFIG.required_selection_count} 선택됨")
        self.next_btn.configure(state="normal" if len(self.selected) == CONFIG.required_selection_count else "disabled")

    def next(self) -> None:
        if len(self.selected) != CONFIG.required_selection_count:
            return
        ordered = [p for p in self.app.state_obj.captured_paths if p in self.selected]
        self.app.state_obj.selected_paths = ordered
        self.app.show("loading")
