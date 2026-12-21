import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import "pretendard/dist/web/variable/pretendardvariable.css";
import "./styles.css";
import { initializeLocalKiosk, isLocalKiosk, isPublicBooth } from "./lib/localKiosk";

async function mount() {
  if (!isPublicBooth && /^\/self(?:\/|$)/.test(location.pathname)) {
    const external = import.meta.env.VITE_SELF_STUDIO_URL;
    if (!isLocalKiosk && external && new URL(external).protocol === "https:" && new URL(external).origin !== location.origin) {
      location.replace(new URL(location.pathname, external));
      return;
    }
    document.title = "셀프 프레임 · 해솔네컷";
    const { Studio } = await import("./self/Studio");
    ReactDOM.createRoot(document.getElementById("root")!).render(<React.StrictMode><Studio /></React.StrictMode>);
    return;
  }
  if (isLocalKiosk) {
    document.documentElement.classList.add("local-kiosk");
    try { await initializeLocalKiosk(); }
    catch {
      document.getElementById("root")!.textContent = "로컬 프로그램에 연결할 수 없습니다. 해솔네컷 실행 바로가기로 다시 시작해주세요.";
      return;
    }
  }
  ReactDOM.createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);
}
void mount();
