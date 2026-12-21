import { useState } from "react";
import { SamplePrint } from "./Booth";
import { HomeDialog } from "./HomeDialog";
import { asset } from "./design/asset";
import { FOREST_ID, HAESOL_ID, MODES } from "./shared/flow";
import { CHIIKAWA_FRAME_ID } from "./shared/chiikawaFrame";
import "./home.css";

type Theme = typeof MODES[number]["theme"];

function FrameArt({ theme }: { theme: Theme }) {
  switch (theme) {
    case "bio":
      return <>
        <span className="cover-type" aria-hidden="true">CHA<br/>&amp; BIO</span>
        <span className="cover-caption">
          <strong>CHA &amp; BIO</strong>
          <span>차병헌 <b>♥</b> 비오와 함께하는 네 컷</span>
        </span>
        <span className="cover-collage" aria-hidden="true">
          <SamplePrint frameId="bh_bio_black"/>
          <SamplePrint frameId="bh_bio_pink"/>
          <img src={asset("mascots/cha-bio-hd.png")} alt=""/>
        </span>
      </>;
    case "haesol":
    case "chiikawa": {
      const haesol = theme === "haesol";
      return <>
        <strong>{haesol ? "HAESOL" : "CHAIKAWA"}</strong>
        <span>{haesol ? "해솔이 스티커로 꾸미기" : "차의카와 · AI 프레임"}</span>
        <span className="character-pair" aria-hidden="true">
          <SamplePrint frameId={haesol ? HAESOL_ID : CHIIKAWA_FRAME_ID}/>
          <img alt="" src={asset(haesol ? "mascots/haesol.png" : "chiikawa/card-character-left.png")}/>
        </span>
      </>;
    }
    case "basic":
    case "forest": {
      const forest = theme === "forest";
      return <>
        <strong>{forest ? "CHA FOREST" : "BASIC"}</strong>
        <span>{forest ? "차대의숲 · AI 프레임" : "기본 프레임 · 블랙 & 화이트"}</span>
        <span className="print-pair" aria-hidden="true">
          <SamplePrint frameId={forest ? FOREST_ID : "basic_black"} alternate={forest}/>
          <SamplePrint frameId={forest ? FOREST_ID : "basic_white"}/>
        </span>
      </>;
    }
  }
}

export function Home({ onSelect }: { onSelect: (id: string) => void }) {
  const [recommending, setRecommending] = useState(false);
  const frame = (theme: Theme) => {
    const mode = MODES.find(item => item.theme === theme)!;
    return <button className={"showcase frame-" + theme} onClick={() => onSelect(mode.id)}
      aria-label={mode.title} aria-description={mode.description}>
      <FrameArt theme={theme}/>
    </button>;
  };
  return <section className="collection" aria-label="프레임 선택">
    <div className="collection-top">
      {frame("bio")}
      {frame("haesol")}
      {frame("chiikawa")}
      <button className="showcase discovery" aria-haspopup="dialog" onClick={() => setRecommending(true)}>
        <span className="discovery-copy">
          <span>해솔네컷 추천</span>
          <strong>뭘 고를지 고민될 땐</strong>
          <span className="ink-action">추천받기</span>
        </span>
        <span className="mix" aria-hidden="true">
          <span><img src={asset("haesol/image 113.svg")} alt=""/></span>
          <span><img src={asset("main/image-137.png")} alt=""/></span>
          <span><img src={asset("chiikawa/sample-3.png")} alt=""/></span>
        </span>
      </button>
    </div>
    <div className="collection-bottom">
      {frame("basic")}
      {frame("forest")}
      <div className="showcase chaworld">
        <div className="chaworld-title">
          <strong>차의월드</strong>
          <span>COMING SOON</span>
        </div>
        <img alt="" src={asset("chaworld-room.svg")}/>
      </div>
    </div>
    {recommending && <HomeDialog onClose={() => setRecommending(false)} onSelect={onSelect}/>}
  </section>;
}
