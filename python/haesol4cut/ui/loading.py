from __future__ import annotations

import json
import threading
import tkinter as tk
from pathlib import Path
from uuid import uuid4

from haesol4cut.config import CONFIG
from haesol4cut.image.frame_overlay import apply_frame
from haesol4cut.image.processor import compose_strip_4x6
from haesol4cut.print.printer import print_image
from haesol4cut.qr.generator import generate_qr_image
from haesol4cut.supabase.uploader import Uploader
from haesol4cut.ui.base import BaseScreen


class LoadingScreen(BaseScreen):
    def __init__(self, parent: tk.Misc, app) -> None:
        super().__init__(parent, app)
        self.status = tk.StringVar(value="")
        self.heading("처리 중입니다").pack(pady=60)
        tk.Label(self, textvariable=self.status, font=("Malgun Gothic", 22), fg="#FFFFFF", bg="#0B1A3A").pack(pady=30)
        self.uploader = Uploader()

    def on_show(self) -> None:
        self.status.set("이미지를 합성하고 있습니다...")
        threading.Thread(target=self.run_pipeline, daemon=True).start()

    def _set_status(self, text: str) -> None:
        self.after(0, lambda: self.status.set(text))

    def run_pipeline(self) -> None:
        state = self.app.state_obj
        session_id = str(uuid4())
        state.session_id = session_id
        work_dir = Path(state.session_dir or CONFIG.outputs_dir)
        framed_paths: list[Path] = []
        for idx, path in enumerate(state.selected_paths):
            output = Path(work_dir, f"selected_framed_{idx + 1}.jpg")
            framed_paths.append(apply_frame(path, output, state.frame_name))
        self._set_status("4컷 스트립을 생성합니다...")
        strip_path = Path(work_dir, "final_strip.jpg")
        compose_strip_4x6(framed_paths, strip_path, CONFIG.strip_size)
        state.strip_path = strip_path
        self._set_status("업로드와 QR을 준비합니다...")
        metadata = {
            "session_id": session_id,
            "frame": state.frame_name,
            "quantity": state.quantity,
            "selected": [p.name for p in state.selected_paths],
        }
        gallery_url = self.uploader.upload_session(session_id, [strip_path, *framed_paths], metadata)
        state.gallery_url = gallery_url
        qr_path = Path(work_dir, "qr.png")
        state.qr_path = generate_qr_image(gallery_url, qr_path)
        Path(work_dir, "metadata.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
        self._set_status("인쇄 중입니다...")
        print_image(strip_path, state.quantity)
        self._set_status("완료되었습니다")
        self.after(400, lambda: self.app.show("complete"))
