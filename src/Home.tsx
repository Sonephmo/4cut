import { useState } from "react";
import { SamplePrint } from "./Booth";
import { HomeDialog } from "./HomeDialog";
import { asset } from "./design/asset";
import { FOREST_ID, HAESOL_ID, MODES, isAiFrame } from "./shared/flow";
import { isPublicBooth } from "./lib/localKiosk";
import { CHIIKAWA_FRAME_ID } from "./shared/chiikawaFrame";
import "./home.css";

type Theme = typeof MODES[number]["theme"];

function SelfPrintArt() {
  return <svg aria-hidden="true" className="self-print-art" viewBox="0 0 248 206" fill="none">
    <g transform="rotate(-12 102 103)">
      <rect x="45" y="16" width="121" height="178" rx="7" fill="#d0dfff"/>
      <rect x="40" y="10" width="121" height="178" rx="7" fill="#2755e7"/>
      <rect x="48" y="18" width="49" height="54" rx="2" fill="#bbe9ff"/>
      <circle cx="82" cy="32" r="8" fill="#ffda54"/>
      <path d="M48 58 63 37 77 54 84 45 97 60V72H48Z" fill="#fff"/>
      <rect x="104" y="18" width="49" height="54" rx="2" fill="#ffc3d2"/>
      <circle cx="128.5" cy="45" r="17" fill="#fff"/>
      <path d="M123 39v4m11-4v4m-14 6q8 11 17 0" stroke="#234dd6" strokeWidth="3" strokeLinecap="round"/>
      <rect x="48" y="79" width="49" height="54" rx="2" fill="#a5bcff"/>
      <path d="M72 87c1 13 6 18 20 19-14 2-19 7-20 19-2-12-7-17-19-19 12-1 17-6 19-19Z" fill="white"/>
      <rect x="104" y="79" width="49" height="54" rx="2" fill="#fff0a6"/>
      <path d="M128 122c-6-6-18-13-18-22a10 10 0 0 1 18-5 10 10 0 0 1 18 5c0 9-12 16-18 22Z" fill="#ff779c"/>
      <path d="M57 163q39-29 16 1t23-3q9-10 7 2t25-6" stroke="white" strokeWidth="4.5" strokeLinecap="round"/>
    </g>
    <g transform="translate(134 151) rotate(-54)">
      <path d="M0 0 34-14H136a9 9 0 0 1 9 9V5a9 9 0 0 1-9 9H34Z" fill="#153bba" opacity=".24" transform="translate(-4 5)"/>
      <path d="M0 0 34-14H136a9 9 0 0 1 9 9V5a9 9 0 0 1-9 9H34Z" fill="#ffd6a4"/>
      <path d="M0 0 13-5V5Z" fill="#182864"/>
      <path d="M34-14h81v28H34l-6-7 6-7-6-7Z" fill="#ffcc34"/>
      <path d="M34-14h81v7H28Z" fill="#ffec8b"/>
      <path d="M28 7h87v7H34Z" fill="#ff962f"/>
      <path d="M115-14h12v28h-12Z" fill="#deedff"/>
      <path d="M115 7h12v7h-12Z" fill="#9ab8fb"/>
      <path d="M127-14h9a9 9 0 0 1 9 9V5a9 9 0 0 1-9 9h-9Z" fill="#ff829f"/>
    </g>
    <path d="M197 6q2 19 21 21-19 2-21 21-2-19-21-21 19-2 21-21Z" fill="#ffca33"/>
    <path d="M16 77q2 11 13 13-11 2-13 13Q14 92 3 90q11-2 13-13Z" fill="#3f71ff"/>
    <path d="m198 150 19-8m-20 21 13 6" stroke="#3f71ff" strokeWidth="6" strokeLinecap="round"/>
  </svg>;
}

function FrameArt({ theme }: { theme: Theme }) {
  switch (theme) {
    case "self":
      return <>
        <strong>SELF FRAME</strong>
          <span>셀프 프레임 · 모두의 디자인</span>
        <SelfPrintArt/>
      </>;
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
        <span>{haesol ? "해솔이 스티커로 꾸미기" : isPublicBooth ? "차의카와 · 현장 전용" : "차의카와 · AI 프레임"}</span>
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
        <span>{forest ? isPublicBooth ? "차대의숲 · 현장 전용" : "차대의숲 · AI 프레임" : "기본 프레임 · 블랙 & 화이트"}</span>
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
    const onsite = isPublicBooth && isAiFrame(mode.id);
    return <button className={"showcase frame-" + theme} onClick={() => onSelect(mode.id)}
      disabled={onsite} aria-label={onsite ? mode.title + " · 현장 전용" : mode.title} aria-description={mode.description}>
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
      {frame("self")}
    </div>
    {recommending && <HomeDialog onClose={() => setRecommending(false)} onSelect={onSelect}/>}
  </section>;
}
