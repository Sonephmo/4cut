import { asset } from "./design/asset";
import { getPocheonFrame, PR_FRAMES } from "./shared/pocheonFrames";

export function PocheonBackdrop() {
  return <div className="pocheonBackdrop" aria-hidden="true" />;
}

export function PocheonFrame({ frameId, photos = [] }: { frameId: string; photos?: readonly (string | null)[] }) {
  const frame = getPocheonFrame(frameId);
  return <div className="pocheonFrame" aria-label={frame.name}>
    <img className="pocheonFrame__art" src={asset(frame.src)} alt="" />
    {/* Photos cover the supplied openings, including their residual translucent pixels. */}
    {frame.slots.map((slot, i) => <div key={i} className="pocheonFrame__photo" style={{
      left: `${slot.x / frame.width * 100}%`, top: `${slot.y / frame.height * 100}%`,
      width: `${slot.w / frame.width * 100}%`, height: `${slot.h / frame.height * 100}%`,
      borderRadius: `${slot.r / slot.w * 100}% / ${slot.r / slot.h * 100}%`,
    }}>{photos[i] ? <img src={photos[i]!} alt={`선택 사진 ${i + 1}`} /> : <span>{i + 1}</span>}</div>)}
  </div>;
}

export function PocheonStyleSelect({ onSelect }: { onSelect: (id: string) => void }) {
  return <section className="pocheonStyleSelect" aria-label="한국PR학회 프레임 선택">
    <PocheonBackdrop />
    <div className="pocheonStyleSelect__cards">{PR_FRAMES.map(frame =>
      <button type="button" key={frame.id} onClick={() => onSelect(frame.id)} aria-label={frame.name}>
        <img src={asset(frame.src)} alt={`${frame.name} 프레임`} />
      </button>
    )}</div>
  </section>;
}
