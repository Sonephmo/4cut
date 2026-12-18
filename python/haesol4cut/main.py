from __future__ import annotations

import tkinter as tk
from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional

from haesol4cut.config import CONFIG
from haesol4cut.ui.capture import CaptureScreen
from haesol4cut.ui.complete import CompleteScreen
from haesol4cut.ui.frame_select import FrameSelectScreen
from haesol4cut.ui.loading import LoadingScreen
from haesol4cut.ui.quantity import QuantityScreen
from haesol4cut.ui.select import SelectScreen
from haesol4cut.ui.start import StartScreen


@dataclass
class AppState:
    frame_name: str = "welcome"
    quantity: int = 1
    session_dir: Optional[Path] = None
    captured_paths: list[Path] = field(default_factory=list)
    selected_paths: list[Path] = field(default_factory=list)
    session_id: str = ""
    strip_path: Optional[Path] = None
    qr_path: Optional[Path] = None
    gallery_url: str = ""

    def reset(self) -> None:
        self.frame_name = "welcome"
        self.quantity = 1
        self.session_dir = None
        self.captured_paths = []
        self.selected_paths = []
        self.session_id = ""
        self.strip_path = None
        self.qr_path = None
        self.gallery_url = ""


class HaesolApp(tk.Tk):
    def __init__(self) -> None:
        super().__init__()
        self.title(CONFIG.app_name)
        self.geometry("1200x800")
        self.configure(bg="#0B1A3A")
        self.state_obj = AppState()
        container = tk.Frame(self, bg="#0B1A3A")
        container.pack(fill="both", expand=True)
        self.screens = {
            "start": StartScreen(container, self),
            "frame_select": FrameSelectScreen(container, self),
            "quantity": QuantityScreen(container, self),
            "capture": CaptureScreen(container, self),
            "select": SelectScreen(container, self),
            "loading": LoadingScreen(container, self),
            "complete": CompleteScreen(container, self),
        }
        for screen in self.screens.values():
            screen.place(relx=0, rely=0, relwidth=1, relheight=1)
        self.show("start")

    def show(self, screen_name: str) -> None:
        screen = self.screens[screen_name]
        if hasattr(screen, "on_show"):
            screen.on_show()
        screen.tkraise()


def main() -> None:
    CONFIG.outputs_dir.mkdir(parents=True, exist_ok=True)
    CONFIG.queue_dir.mkdir(parents=True, exist_ok=True)
    CONFIG.local_gallery_dir.mkdir(parents=True, exist_ok=True)
    app = HaesolApp()
    app.mainloop()


if __name__ == "__main__":
    main()

