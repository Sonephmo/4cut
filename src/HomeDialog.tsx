import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon, SamplePrint } from "./Booth";
import { isAiFrame, STANDARD_MODES } from "./shared/flow";
import { isPublicBooth } from "./lib/localKiosk";
import "./home-dialog.css";

type Mode = typeof STANDARD_MODES[number];
type Props = {
  onClose: () => void;
  onSelect: (id: string) => void;
};

const tastes = {
  haesol: "스티커로 직접 꾸미고 싶어요",
  basic: "깔끔하게 사진만 담고 싶어요",
  bio: "학교 마스코트와 함께 찍고 싶어요",
  forest: "숲속 마을에 놀러 가고 싶어요",
  chiikawa: "귀여운 캐릭터가 되고 싶어요",
};

export function HomeDialog({ onClose, onSelect }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const [pick, setPick] = useState<Mode | null>(null);
  const ai = pick && isAiFrame(pick.id);

  useLayoutEffect(() => {
    const el = dialog.current!;
    const trigger = document.activeElement;
    el.showModal();
    return () => {
      el.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  useLayoutEffect(() => {
    dialog.current!.scrollTop = 0;
    title.current?.focus({ preventScroll: true });
  }, [pick]);

  return createPortal(
    <dialog className="home-dialog" ref={dialog} aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="hd-content">
        <header>
          <h2 ref={title} tabIndex={-1} id={titleId}>
            {pick ? "이 프레임을 추천해요" : "어떤 사진을 남길까요?"}
          </h2>
          <button className="hd-close" type="button" aria-label="닫기" onClick={onClose}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M5 5l14 14M19 5 5 19" />
            </svg>
          </button>
        </header>
        {pick ? <>
          <div className="hd-result" aria-live="polite">
            <span className="hd-art" aria-hidden="true"><SamplePrint frameId={pick.id} /></span>
            <strong>{pick.title}</strong>
            <p>{pick.description}</p>
            <p className="hd-count">{ai ? "AI 변환 · 3장 촬영 후 1장 선택" : "6장 촬영 후 4장 선택"}</p>
          </div>
          {ai && <p className="hd-note">선택한 사진 한 장을 외부 AI 서비스로 전송해 변환해요.</p>}
          <div className="hd-actions">
            <button className="hd-again" type="button" onClick={() => setPick(null)}>다시 추천</button>
            <button className="hd-primary" type="button" onClick={() => onSelect(pick.id)}>이 프레임으로</button>
          </div>
        </> : <div className="hd-choices">
          {STANDARD_MODES.filter(mode => !isPublicBooth || !isAiFrame(mode.id)).map(mode =>
            <button type="button" key={mode.id} onClick={() => setPick(mode)}>
              <span>{tastes[mode.theme]}{isAiFrame(mode.id) && <small>AI</small>}</span>
              <Icon name="arrow" />
            </button>)}
        </div>}
      </div>
    </dialog>,
    document.body,
  );
}
