import { useRef, type CSSProperties, type Dispatch, type PointerEvent, type SetStateAction } from "react";
import { asset } from "./design/asset";
import { FramePreview, SelfSlotOverlay } from "./FramePreview";
import { BASIC_FRAME, BIO_FRAME, FRAME_DATA } from "./lib/composeCanvas";
import { AC_FRAME } from "./shared/animalCrossingFrame";
import { CHIIKAWA_FRAME, CHIIKAWA_FRAME_ID } from "./shared/chiikawaFrame";
import { isAiFrame, SELF_FRAME_ID } from "./shared/flow";
import { SELF_SLOT_COUNT } from "./shared/selfShots";
import type { Shot, StickerPlacement } from "./shared/types";
import "./photo-studio.css";

type PhotoSelectionProps = {
  frameId: string;
  selfFrameUrl?: string | null;
  shots: Shot[];
  selectedShots: Shot[];
  onToggle: (index: number) => void;
  error: string | null;
};

function SelfPhotoPairs({ shots, selfFrameUrl, onToggle }: Pick<PhotoSelectionProps, "shots" | "selfFrameUrl" | "onToggle">) {
  return <div className="studio-pairs">
    {BASIC_FRAME.slots.map((slot,i) => (
      <div className="studio-pair" key={i} role="group" aria-label={`${i + 1}번 칸`}
        style={{ "--shot-ratio": slot.w / slot.h } as CSSProperties}>
        <strong>{i + 1}번 칸</strong>
        {[i,i + SELF_SLOT_COUNT].map((index,pass) => {
          const shot = shots[index];
          const selected = shot?.selectedOrder === i + 1;
          return <button key={index} type="button" className="studio-shot" aria-pressed={selected}
            aria-label={`${i + 1}번 칸 ${pass === 0 ? "첫" : "두"} 번째 사진`}
            disabled={!shot?.captured || !shot.previewUrl} onClick={() => onToggle(index)}>
            {shot?.previewUrl && <img className="studio-photo" src={shot.previewUrl} alt="" draggable={false}/>}
            {selfFrameUrl && <SelfSlotOverlay src={selfFrameUrl} index={i}/>}
            {selected && <span className="studio-order" aria-hidden="true">✓</span>}
          </button>;
        })}
      </div>
    ))}
  </div>;
}

export function PhotoSelection({ frameId, selfFrameUrl, shots, selectedShots, onToggle, error }: PhotoSelectionProps) {
  const single = isAiFrame(frameId);
  const frame = frameId.startsWith("bh_bio") ? BIO_FRAME : BASIC_FRAME;
  const slot = single ? (frameId === CHIIKAWA_FRAME_ID ? CHIIKAWA_FRAME : AC_FRAME).photo : frame.slots[0];
  const photo = selectedShots[0]?.previewUrl;
  const ratios = {
    "--sheet-ratio": single ? slot.w / slot.h : frame.width / frame.height,
    "--shot-ratio": slot.w / slot.h,
  } as CSSProperties;

  return (
    <section className="photo-studio" aria-label="사진 선택" style={ratios}>
      <div className={`studio-layout ${single ? "studio-layout--single" : ""}`}>
        <div className="studio-preview">
          <div className="studio-sheet">
            {single ? (
              photo ? <img className="studio-photo" alt="선택한 사진" src={photo} /> :
                <div className="studio-empty">
                  <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                    <rect x="3" y="3" width="18" height="18" rx="3" />
                    <circle cx="8.5" cy="8.5" r="1.6" />
                    <path d="m4 18 5-5 3 3 4-5 5 6" strokeLinejoin="round" />
                  </svg>
                  선택한 사진
                </div>
            ) : <FramePreview frameId={frameId} selfFrameUrl={selfFrameUrl} selectedShots={selectedShots} />}
          </div>
        </div>
        <div className="studio-gallery">
          <div className="studio-contact">
            {frameId === SELF_FRAME_ID ?
              <SelfPhotoPairs shots={shots} selfFrameUrl={selfFrameUrl} onToggle={onToggle}/> :
              <div className="studio-shots">
              {shots.map(({ index, captured, previewUrl, selectedOrder }) => {
                const selected = selectedOrder !== null;
                return (
                  <button type="button" key={index} className="studio-shot" aria-pressed={selected}
                    aria-label={`사진 ${index + 1}${selected ? `, ${selectedOrder}번째 선택` : ""}`}
                    disabled={!captured || !previewUrl || (!single && !selected && selectedShots.length === frame.slots.length)}
                    onClick={() => onToggle(index)}>
                    {previewUrl && <img className="studio-photo" src={previewUrl} alt="" draggable={false} />}
                    <span className="studio-order" aria-hidden="true">{selectedOrder}</span>
                  </button>
                );
              })}
              </div>}
          </div>
          {error && <p className="studio-error" role="alert">{error}</p>}
        </div>
      </div>
    </section>
  );
}

const COLORS = [
  ["FFFFFF", "화이트"], ["F3EBD5", "크림"], ["FF8C8F", "핑크"], ["C8FD9A", "라임"],
  ["EAAAFF", "라벤더"], ["FFFF94", "옐로우"], ["83BEFE", "스카이"],
  ["000000", "블랙"], ["5C5C5C", "그레이"], ["C10000", "레드"], ["63CA7D", "그린"],
  ["9F8EFF", "바이올렛"], ["FFCF8B", "피치"], ["5656FF", "블루"],
].map(([hex, name]) => ({ id: `color_${hex}`, name }));

const STICKERS = [
  "mc_6", "mc_6-1", "mc_6-2", "mc_6-3", "mc_6-4", "mc_6-5",
  "image 108", "image 113", "nurse_8", "nurse_8-1", "세유1", "DH_4",
  "AI_3", "AI_2", "AI_5", "AI_1", "AI_7", "image 110", "image 111", "image 109",
  "nurse_7", "nurse_8-2", "세유2", "상심2", "경영1", "경영2", "디보1", "바식2",
  "바식1", "시스템2", "시스템1", "약학1", "data_2", "data_7", "약학2",
].map(name => `haesol/${name}.svg`);

type StickerEditorProps = {
  selectedShots: Shot[];
  color: string;
  onColor: (color: string) => void;
  stickers: StickerPlacement[];
  onStickers: Dispatch<SetStateAction<StickerPlacement[]>>;
  active: StickerPlacement | null;
  onActive: Dispatch<SetStateAction<StickerPlacement | null>>;
};

const { width, height } = BASIC_FRAME;

function stickerStyle({ x, y, w, h }: StickerPlacement): CSSProperties {
  return {
    left: `${x / width * 100}%`, top: `${y / height * 100}%`,
    width: `${w / width * 100}%`, height: `${h / height * 100}%`,
  };
}

function sheetPoint(event: PointerEvent<HTMLButtonElement>) {
  const rect = event.currentTarget.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * width / rect.width,
    y: (event.clientY - rect.top) * height / rect.height,
  };
}

export function StickerEditor({ selectedShots, color, onColor, stickers, onStickers, active, onActive }: StickerEditorProps) {
  const drag = useRef<{ pointerId: number; dx: number; dy: number } | null>(null);

  function choose(src: string) {
    // 사진과 문구 사이에서 시작해 처음부터 얼굴을 가리지 않는다.
    const size = 48;
    const offset = [0, -1, 1, -2, 2][stickers.length % 5];
    const bottom = BASIC_FRAME.slots[2];
    onActive(active ? { ...active, src } : {
      src, w: size, h: size, x: (width - size) / 2 + offset * (size + 6),
      y: (bottom.y + bottom.h + BASIC_FRAME.quote.y - size) / 2,
    });
  }

  function confirm() {
    if (!active) return;
    onStickers(previous => [...previous, active]);
    onActive(null);
  }

  function undo() {
    if (active) onActive(null);
    else onStickers(previous => previous.slice(0, -1));
  }

  function move(x: number, y: number) {
    onActive(current => current && {
      ...current,
      x: Math.max(0, Math.min(width - current.w, x)),
      y: Math.max(0, Math.min(height - current.h, y)),
    });
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>) {
    if (!active || !event.isPrimary || event.button !== 0) return;
    const point = sheetPoint(event);
    const dx = point.x - active.x;
    const dy = point.y - active.y;
    const inside = dx >= 0 && dx <= active.w && dy >= 0 && dy <= active.h;
    drag.current = {
      pointerId: event.pointerId,
      dx: inside ? dx : active.w / 2,
      dy: inside ? dy : active.h / 2,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!inside) move(point.x - active.w / 2, point.y - active.h / 2);
  }

  return (
    <section className="photo-studio" aria-label="프레임 꾸미기" style={{ "--sheet-ratio": width / height } as CSSProperties}>
      <div className="studio-layout studio-layout--editor">
        <div className="studio-edit">
          <div className="studio-preview">
            <div className="studio-sheet">
              <FramePreview frameId={color || "designed_default"} selectedShots={selectedShots} />
              {stickers.map((s, i) => (
                <img key={i} src={asset(s.src)} alt="" className="studio-sticker" style={stickerStyle(s)} />
              ))}
              {active && (
                <button type="button" className="studio-placement" aria-label="스티커 이동. 방향키로 옮기고 Enter로 확정하세요."
                  onPointerDown={startDrag}
                  onPointerMove={event => {
                    if (drag.current?.pointerId !== event.pointerId) return;
                    const { x, y } = sheetPoint(event);
                    move(x - drag.current.dx, y - drag.current.dy);
                  }}
                  onLostPointerCapture={() => { drag.current = null; }}
                  onKeyDown={event => {
                    const step = event.shiftKey ? 12 : 3;
                    switch (event.key) {
                      case "ArrowLeft": move(active.x - step, active.y); break;
                      case "ArrowRight": move(active.x + step, active.y); break;
                      case "ArrowUp": move(active.x, active.y - step); break;
                      case "ArrowDown": move(active.x, active.y + step); break;
                      case "Escape": undo(); break;
                      default: return;
                    }
                    event.preventDefault();
                  }}
                  onClick={event => { if (event.detail === 0) confirm(); }}>
                  <img src={asset(active.src)} draggable={false} alt="" className="studio-sticker" style={stickerStyle(active)} />
                </button>
              )}
            </div>
          </div>
          <div className="studio-tools">
            <button type="button" onClick={undo} disabled={!active && !stickers.length}>
              <svg viewBox="0 0 24 24" width="1.15em" height="1.15em" fill="none" stroke="currentColor"
                strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" aria-hidden="true">
                <path d="m9 4-6 6 6 6M3 10h11a6 6 0 0 1 6 6v4" />
              </svg>
              되돌리기
            </button>
            <button type="button" onClick={confirm} disabled={!active}>위치 확정</button>
          </div>
        </div>
        <div className="studio-palette">
          <h2>프레임 색상 <span>{COLORS.find(option => option.id === color)?.name}</span></h2>
          <div className="studio-colors">
            {COLORS.map(({ id, name }) => (
              <button key={id} type="button" onClick={() => onColor(id)} aria-pressed={color === id} aria-label={name}>
                <span style={{ background: FRAME_DATA[id].bgColor }} />
              </button>
            ))}
          </div>
          <h2>스티커 <span>{active ? "끌거나 눌러서 위치를 정하세요" : "원하는 해솔이를 골라보세요"}</span></h2>
          <div className="studio-stickers">
            {STICKERS.map((src, index) => (
              <button type="button" key={src} aria-label={`해솔이 스티커 ${index + 1}`}
                aria-pressed={active?.src === src} onClick={() => choose(src)}>
                <img src={asset(src)} alt="" draggable={false} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
