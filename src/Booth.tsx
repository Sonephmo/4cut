import { useState } from "react";
import { asset } from "./design/asset";
import { localPrintSamples } from "./lib/localKiosk";
import { FramePreview } from "./FramePreview";
import { BASIC_FRAME, BIO_FRAME } from "./lib/composeCanvas";
import { modeFor, HAESOL_ID, FOREST_ID, SELF_FRAME_ID } from "./shared/flow";
import { AC_FRAME } from "./shared/animalCrossingFrame";
import { CHIIKAWA_FRAME, CHIIKAWA_FRAME_ID } from "./shared/chiikawaFrame";
import type { ChiikawaStyle } from "./shared/types";

const symbols = {
  gear: <><path d="M9 4.1 10 2h4l1 2.1 2 .9 2.3-.7 2 3.5-1.6 1.8.2 2.4-.2 2.4 1.6 1.8-2 3.5-2.3-.7-2 .9-1 2.1h-4l-1-2.1-2-.9-2.3.7-2-3.5 1.6-1.8-.2-2.4.2-2.4-1.6-1.8 2-3.5L7 5Z"/><circle cx="12" cy="12" r="3.4"/></>,
  sound: <><path d="M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14"/></>,
  mute: <path d="M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5"/>,
  home: <path d="m3 10 9-8 9 8v9a2 2 0 0 1-2 2h-5v-7h-4v7H5a2 2 0 0 1-2-2Z"/>,
  arrow: <path d="M4 12h16m-7-7 7 7-7 7"/>,
  back: <path d="M20 12H4m7-7-7 7 7 7"/>,
  sparkle: <path fill="currentColor" stroke="none" d="M9 3q1.4 8.7 9 10-7.6 1.3-9 10Q7.6 14.3 0 13 7.6 11.7 9 3Zm10-3q.6 4.3 5 5-4.4.7-5 5-.7-4.3-5-5 4.3-.7 5-5Z"/>,
  check: <path d="m4 12 5 5L20 6"/>,
  minus: <path d="M4 12h16"/>,
  plus: <path d="M4 12h16M12 4v16"/>,
  camera: <><path d="M3 7h4l2-3h6l2 3h4v13H3Z"/><circle cx="12" cy="13" r="4"/></>,
};

export function Icon({ name }: { name: keyof typeof symbols }) {
  return <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{symbols[name]}</svg>;
}

export function Wordmark() {
  return <div className="wordmark">
    <svg viewBox="0 0 42 42" aria-hidden="true" fill="currentColor">
      <rect x="1" y="1" width="18" height="18" rx="5"/><rect x="1" y="23" width="18" height="18" rx="5"/>
      <rect x="23" y="23" width="18" height="18" rx="5"/>
      <path d="M32 0Q33 8.5 42 10Q33 11.5 32 20Q31 11.5 22 10Q31 8.5 32 0Z"/>
    </svg>
    해솔네컷
  </div>;
}

// Only menu samples use these images. They never enter the camera or print queue.
const characterSamples = {
  human: "chiikawa/sample-1.png",
  animal: "chiikawa/sample-3.png",
};

type SamplePrintProps = { frameId: string; style?: ChiikawaStyle; alternate?: boolean };

export function SamplePrint({ frameId, style = "human", alternate = false }: SamplePrintProps) {
  const chiikawa = frameId === CHIIKAWA_FRAME_ID;
  const ai = chiikawa || frameId === FOREST_ID;
  const haesol = frameId === HAESOL_ID;
  const bio = frameId.startsWith("bh_bio");
  const sheet = chiikawa ? CHIIKAWA_FRAME : ai ? AC_FRAME : bio ? BIO_FRAME : BASIC_FRAME;
  const portraits = bio ? "studio-sample.png" : haesol ? "haesol-sample.png" : "basic-sample.png";
  const forestImage = alternate ? "main/image-134.png" : "main/image-136.png";
  const color = haesol ? "color_83BEFE" : frameId === "basic_001" ? "basic_black" :
    frameId === "bh_bio" ? "bh_bio_pink" : frameId;
  const name = chiikawa ? "chiikawa-" + style : haesol ? "haesol" :
    ai ? (alternate ? "forest-alt" : "forest") : color.replace(/^bh_/, "").replace("_", "-");
  const local = localPrintSamples[name];
  const [failed, setFailed] = useState<string>();
  const aspectRatio = `${sheet.width} / ${sheet.height}`;
  if (local && local !== failed) {
    return <span className="sample-print" style={{ aspectRatio }}>
      <img alt="인화 예시" src={local} onError={() => setFailed(local)}/>
    </span>;
  }

  return <span className="sample-print" style={{ aspectRatio }}>
    {ai ? <AiPreview chiikawa={chiikawa} sample
      imageUrl={asset(chiikawa ? characterSamples[style] : forestImage)} /> :
      <FramePreview frameId={color} sampleSheet={asset(portraits)} />}
    {haesol && <svg className="sample-stickers" aria-hidden="true" viewBox={`0 0 ${sheet.width} ${sheet.height}`}>
      <image href={asset("haesol/image 113.svg")} x="45" y="299" width="48" height="48" />
      <image href={asset("haesol/mc_6.svg")} x="194" y="299" width="48" height="48" />
    </svg>}
  </span>;
}

const choices = {
  basic: [
    { id: "basic_black", label: "블랙" },
    { id: "basic_white", label: "화이트" },
  ],
  bio: [
    { id: "bh_bio_black", label: "블랙" },
    { id: "bh_bio_pink", label: "핑크" },
  ],
  chiikawa: [
    { id: "human", label: "사람형" },
    { id: "animal", label: "동물형" },
  ],
} as const;

export function FrameChoices({ frameId, style, onChange }: {
  frameId: string; style: ChiikawaStyle; onChange: (id: string) => void;
}) {
  const { theme } = modeFor(frameId);
  if (theme !== "basic" && theme !== "bio" && theme !== "chiikawa") return null;
  return <div className="choice-list">
    {choices[theme].map(option => <button key={option.id} aria-label={option.label}
      aria-pressed={option.id === (theme === "chiikawa" ? style : frameId)}
      onClick={() => onChange(option.id)}>
      <span aria-hidden="true" className="choice-photo">
        {option.id === "human" || option.id === "animal"
          ? <SamplePrint frameId={CHIIKAWA_FRAME_ID} style={option.id} />
          : <SamplePrint frameId={option.id} />}
      </span>
      <span className="choice-label"><span className="choice-check"><Icon name="check"/></span>{option.label}</span>
    </button>)}
  </div>;
}

export function OrderPreview({ frameId, style, selfFrameUrl }: {
  frameId: string; style: ChiikawaStyle; selfFrameUrl?: string | null;
}) {
  const { theme, title } = modeFor(frameId);
  return <div className={"order-preview tile-" + theme}>
    {frameId === SELF_FRAME_ID ? (
      <span className="sample-print">
        <FramePreview frameId={frameId} selfFrameUrl={selfFrameUrl} />
      </span>
    ) : <SamplePrint frameId={frameId} style={style}/>}
    <strong>{title}</strong>
    {frameId === HAESOL_ID && <span>촬영 후 색과 스티커를 골라요</span>}
  </div>;
}

export function AiPreview({ imageUrl, chiikawa, sample = false }: { imageUrl: string; chiikawa: boolean; sample?: boolean }) {
  const frame = chiikawa ? CHIIKAWA_FRAME : AC_FRAME;
  const art = chiikawa ? CHIIKAWA_FRAME.decorations : [{ ...AC_FRAME.logo, src: AC_FRAME.logoSrc }];
  return <svg className="ai-result" viewBox={`0 0 ${frame.width} ${frame.height}`} role="img" aria-label={sample ? "프레임 예시" : "변환된 인쇄 사진"}>
    <rect width="100%" height="100%" fill={frame.background}/>
    <image href={imageUrl} x={frame.photo.x} y={frame.photo.y} width={frame.photo.w} height={frame.photo.h} preserveAspectRatio="xMidYMid slice"/>
    {art.map(a => <image key={a.src} href={asset(a.src)} x={a.x} y={a.y} width={a.w} height={a.h}/>)}
    {!chiikawa && AC_FRAME.labels.map(a => <text key={a.text} x={a.x + a.w/2 + a.size*a.spacing/2} y={a.y+a.h/2}
      fontFamily={AC_FRAME.font} fontWeight="400" fontSize={a.size} letterSpacing={a.spacing+"em"} fill={AC_FRAME.textColor}
      textAnchor="middle" dominantBaseline="central">{a.text}</text>)}
  </svg>;
}
