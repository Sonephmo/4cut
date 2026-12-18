import { asset } from "./design/asset";
import { MODES, isAiFrame } from "./shared/flow";
import { SamplePrint } from "./Booth";
import "./home.css";

type Theme = typeof MODES[number]["theme"];

function Artwork({ theme }: { theme: Theme }) {
  if (theme === "haesol") return <>
    <svg className="shutter-flash" viewBox="0 0 100 100">
      <path fill="#ffeb30" d="M46 1h9l3 31 24-21 7 7-21 24 31 3v10l-31 3 21 24-7 7-24-21-3 31h-9l-4-31-24 21-7-7 21-24-31-3V45l31-3-21-24 7-7 24 21Z"/>
    </svg>
    <img className="haesol-toy" src={asset("haesol-camera.png")} alt=""/>
    <svg className="glint" viewBox="0 0 100 100">
      <path fill="white" d="M50 0C54 39 61 46 100 50 61 54 54 61 50 100 46 61 39 54 0 50 39 46 46 39 50 0Z"/>
    </svg>
  </>;
  if (theme === "basic") return <>
    <SamplePrint frameId="basic_black"/>
    <SamplePrint frameId="basic_white"/>
  </>;
  if (theme === "bio") return <img className="bio-toy" src={asset("bio-camera.png")} alt=""/>;
  const forest = theme === "forest";
  return <>
    {(forest ? ["main/image-134.png", "main/image-136.png", "main/image-137.png"] :
      ["chiikawa/sample-3.png", "chiikawa/sample-1.png"]).map(src =>
      <span key={src} className="snapshot"><img src={asset(src)} alt=""/></span>)}
    {!forest && <img className="bunny" src={asset("chiikawa/card-character-left.png")} alt=""/>}
  </>;
}

export function Home({ onSelect }: { onSelect: (id: string) => void }) {
  return <section className="menu" aria-label="프레임 선택">
    {MODES.map(({ id, title, description, theme }) =>
      <button key={id} className={"poster tile-" + theme} onClick={() => onSelect(id)}
        aria-label={title} aria-description={description}>
        <strong className="poster-title">
          {theme === "haesol" ? <>해솔<br/>프레임</> :
           theme === "bio" ? <>차병헌<svg viewBox="0 0 32 30" aria-hidden="true">
             <path d="M16 29C14 27 0 18 0 9 0-1 11-3 16 5 21-3 32-1 32 9 32 18 18 27 16 29Z" fill="#fff28b"/>
           </svg>비오</> : title}
          {isAiFrame(id) && <sup>AI</sup>}
        </strong>
        <span className="poster-art" aria-hidden="true"><Artwork theme={theme}/></span>
      </button>)}
  </section>;
}
