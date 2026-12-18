import { useState } from "react";
import { SamplePrint } from "./Booth";
import { HomeDialog } from "./HomeDialog";
import { asset } from "./design/asset";
import { MODES } from "./shared/flow";
import "./home.css";

type Theme = typeof MODES[number]["theme"];

// The hero and two character cards sit above the arch and the circular frame.
function FrameArt({ theme }: { theme: Theme }) {
  switch (theme) {
    case "haesol":
      return <>
        <span className="cover-type" aria-hidden="true">HAESOL<br/>4CUT</span>
        <span className="cover-caption">
          <strong>HAESOL<br/>FOUR CUT</strong>
          <span>해솔이 스티커로 꾸미는 네 컷</span>
        </span>
        <span className="cover-collage" aria-hidden="true">
          <SamplePrint frameId="color_FFFFFF"/>
          <img src={asset("haesol-camera.png")} alt=""/>
          <svg className="ink-mark" viewBox="0 0 80 62" fill="none" stroke="currentColor"
            strokeWidth="5" strokeLinecap="round">
            <path d="M12 3l13 29M46 8l-3 21M70 28 58 38"/>
          </svg>
        </span>
      </>;
    case "bio":
    case "chiikawa": {
      const duo = theme === "bio";
      return <>
        <strong>{duo ? "CHA & BIO" : "CHAIKAWA"}</strong>
        <span>{duo ? "차병헌 ♥ 비오" : "차의카와 · AI 프레임"}</span>
        <img alt="" src={asset(duo ? "bio-camera.png" : "chiikawa/card-character-left.png")}/>
      </>;
    }
    case "basic":
      return <>
        <strong>BASIC</strong>
        <span>기본 프레임 · 블랙 &amp; 화이트</span>
        <span className="basic-prints" aria-hidden="true">
          <SamplePrint frameId="basic_black"/>
          <SamplePrint frameId="basic_white"/>
        </span>
      </>;
    case "forest":
      return <>
        <span>차대의숲 · AI 프레임</span>
        <svg className="petals" viewBox="0 0 160 160" aria-hidden="true">
          {Array.from({ length: 10 }, (_, n) =>
            <circle key={n} r="27" cx="80" cy="28" transform={`rotate(${n * 36} 80 80)`}/>)}
          <circle cx="80" cy="80" r="45"/>
        </svg>
        <strong>Into<br/><em>the</em><br/>Forest</strong>
      </>;
  }
}

export function Home({ onSelect }: { onSelect: (id: string) => void }) {
  const [dialog, setDialog] = useState<"recommend" | "guide" | null>(null);
  const frame = (theme: Theme) => {
    const mode = MODES.find(item => item.theme === theme)!;
    return <button className={"showcase frame-" + theme} onClick={() => onSelect(mode.id)}
      aria-label={mode.title} aria-description={mode.description}>
      <FrameArt theme={theme}/>
    </button>;
  };
  return <section className="collection" aria-label="프레임 선택">
    <div className="collection-top">
      {frame("haesol")}
      {frame("bio")}
      {frame("chiikawa")}
      <button className="showcase discovery" aria-haspopup="dialog" onClick={() => setDialog("recommend")}>
        <span className="discovery-copy">
          <span>해솔네컷 추천</span>
          <strong>뭘 고를지 고민될 땐</strong>
          <span className="ink-action">추천받기</span>
        </span>
        <span className="mix" aria-hidden="true">
          <span><img src={asset("haesol/image 113.svg")} alt=""/></span>
          <span><img src={asset("main/image-136.png")} alt=""/></span>
          <span><img src={asset("chiikawa/sample-3.png")} alt=""/></span>
        </span>
      </button>
    </div>
    <div className="collection-bottom">
      {frame("basic")}
      {frame("forest")}
      <button className="showcase instructions" aria-haspopup="dialog" onClick={() => setDialog("guide")}>
        <strong>해솔네컷이<br/>처음이라면?</strong>
        <span className="ink-action">이용 방법</span>
        <span aria-hidden="true" className="phone-sample">
          <span><img src={asset("studio-sample.png")} alt=""/></span>
        </span>
      </button>
    </div>
    {dialog && <HomeDialog kind={dialog} onClose={() => setDialog(null)} onSelect={onSelect}/>}
  </section>;
}
