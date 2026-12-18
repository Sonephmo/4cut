import { asset } from "./design/asset";
import { MODES, modeFor, isAiFrame, HAESOL_ID } from "./shared/flow";
import { AC_FRAME } from "./shared/animalCrossingFrame";
import { CHIIKAWA_FRAME } from "./shared/chiikawaFrame";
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

function Art({ theme }: { theme: typeof MODES[number]["theme"] }) {
  if (theme === "haesol") return <div className="hero-art" aria-hidden="true">
    <svg className="orbit" viewBox="0 0 480 380" fill="none">
      <path d="M22 280C-12 174 416 33 436 87C461 156 45 353 22 280Z" stroke="white" strokeOpacity=".45" strokeWidth="2.4"/>
      <path d="M93 77Q97 111 125 114Q97 117 93 151Q89 117 61 114Q89 111 93 77M381 209Q385 234 408 237Q385 240 381 265Q377 240 354 237Q377 234 381 209" fill="#ffe470"/>
      <path d="M124 58Q126 73 140 75Q126 77 124 92Q122 77 108 75Q122 73 124 58M409 177Q411 193 426 195Q411 197 409 213Q407 197 392 195Q407 193 409 177" fill="white"/>
      <path d="M312 60l10-27m8 43 23-17m-14 35 26-1" stroke="#fff" strokeWidth="6" strokeLinecap="round"/>
    </svg>
    <img className="hero-camera" src={asset("Group 8.png")} alt=""/>
  </div>;
  if (theme === "basic") return <div className="prints" aria-hidden="true">
    {["black", "white"].map(color => <img key={color} src={asset("basic-frame-" + color + ".png")} alt=""/>)}
  </div>;
  if (theme === "bio") return <div className="bio-art" aria-hidden="true">
    <svg viewBox="0 0 280 135"><path d="M44 69C9 56 33 35 44 51C57 34 78 54 44 69M238 40C211 25 233 14 240 26C251 14 264 34 238 40" fill="#ff7791"/></svg>
    <img src={asset("bh_bio_frame/image 153.png")} alt=""/>
  </div>;
  const forest = theme === "forest";
  return <div className={forest ? "sample-strip" : "sample-strip with-character"} aria-hidden="true">
    {(forest ? ["main/image-137.png", "main/image-136.png", "main/image-134.png"] :
      ["chiikawa/sample-1.png", "chiikawa/sample-3.png"]).map(src =>
      <span key={src}><img src={asset(src)} alt=""/></span>)}
    {!forest && <img className="bunny" src={asset("chiikawa/card-character-left.png")} alt=""/>}
  </div>;
}

export function Home({ onSelect }: { onSelect: (id: string) => void }) {
  return <section className="menu" aria-label="프레임 선택">
    {MODES.map(({ id, title, description, theme }) =>
      <button key={id} className={"tile tile-" + theme} onClick={() => onSelect(id)} aria-label={title}>
        <span className="tile-text">
          <strong>{title}{isAiFrame(id) && <small><Icon name="sparkle"/> AI</small>}</strong>
          <span>{description}</span>
        </span>
        <span className="tile-arrow"><Icon name="arrow"/></span>
        <Art theme={theme}/>
      </button>)}
  </section>;
}

const choices = {
  basic: [
    { id: "basic_black", label: "블랙", src: "basic-frame-black.png" },
    { id: "basic_white", label: "화이트", src: "basic-frame-white.png" },
  ],
  bio: [
    { id: "bh_bio_black", label: "블랙", src: "bh_bio_frame/image 160.png" },
    { id: "bh_bio_pink", label: "핑크", src: "bh_bio_frame/image 161.png" },
  ],
  chiikawa: [
    { id: "human", label: "사람형", src: "chiikawa/sample-1.png" },
    { id: "animal", label: "동물형", src: "chiikawa/sample-3.png" },
  ],
};

export function FrameChoices({ frameId, style, onChange }: {
  frameId: string; style: ChiikawaStyle; onChange: (id: string) => void;
}) {
  const { theme } = modeFor(frameId);
  if (theme !== "basic" && theme !== "bio" && theme !== "chiikawa") return null;
  return <div className="choice-list">
    {choices[theme].map(option => <button key={option.id}
      aria-pressed={option.id === (theme === "chiikawa" ? style : frameId)}
      onClick={() => onChange(option.id)}>
      <span className="choice-photo"><img src={asset(option.src)} alt=""/></span>
      <span className="choice-label">{option.label}</span>
      <span className="choice-check"><Icon name="check"/></span>
    </button>)}
  </div>;
}

export function OrderPreview({ frameId, style }: { frameId: string; style: ChiikawaStyle }) {
  const { theme, title } = modeFor(frameId);
  const photo = theme === "forest" ? "main/image-136.png" : theme === "haesol" ? "Group 8.png" :
    choices[theme].find(o => o.id === (theme === "chiikawa" ? style : frameId))?.src;
  return <div className={"order-preview tile-" + theme}>
    {photo && <img src={asset(photo)} alt={title + " 예시"}/>}
    <strong>{title}</strong>
    {frameId === HAESOL_ID && <span>촬영 후 색과 스티커를 골라요</span>}
  </div>;
}

export function AiPreview({ imageUrl, chiikawa }: { imageUrl: string; chiikawa: boolean }) {
  const frame = chiikawa ? CHIIKAWA_FRAME : AC_FRAME;
  const art = chiikawa ? CHIIKAWA_FRAME.decorations : [{ ...AC_FRAME.logo, src: AC_FRAME.logoSrc }];
  return <svg className="ai-result" viewBox={`0 0 ${frame.width} ${frame.height}`} role="img" aria-label="변환된 인쇄 사진">
    <rect width="100%" height="100%" fill={frame.background}/>
    <image href={imageUrl} x={frame.photo.x} y={frame.photo.y} width={frame.photo.w} height={frame.photo.h} preserveAspectRatio="xMidYMid slice"/>
    {art.map(a => <image key={a.src} href={asset(a.src)} x={a.x} y={a.y} width={a.w} height={a.h}/>)}
    {!chiikawa && AC_FRAME.labels.map(a => <text key={a.text} x={a.x + a.w/2 + a.size*a.spacing/2} y={a.y+a.h/2}
      fontFamily={AC_FRAME.font} fontSize={a.size} letterSpacing={a.spacing+"em"} fill={AC_FRAME.textColor}
      textAnchor="middle" dominantBaseline="central">{a.text}</text>)}
  </svg>;
}
