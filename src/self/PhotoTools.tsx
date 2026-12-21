import { useEffect, useRef, useState } from "react";
import { Blend, Check, Contrast, Palette, Sparkles, Sticker } from "lucide-react";
import type { Layer } from "./art";
import type { PhotoEffect } from "./cutout";

export function PhotoStrip({layers, selected, pick}:{
  layers:Layer[]; selected:number; pick:(index:number)=>void;
}) {
  const current=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    current.current?.scrollIntoView({inline:"nearest",block:"nearest"});
  },[selected]);
  const photos=layers.map((item,i)=>({item,i})).filter(({item})=>item.kind==="image");
  if(!photos.length) return null;
  return <div className="se-photos" role="group" aria-label="편집할 이미지 선택">
    {photos.map(({item,i},number)=>
      <button key={i} ref={selected===i?current:null} onClick={()=>pick(i)}
        aria-pressed={selected===i} aria-label={"이미지 "+(number+1)+(item.source==="naver"?" (네이버)":"")}>
        <img src={item.value} alt=""/>
        {selected===i && <Check aria-hidden="true"/>}
      </button>)}
  </div>;
}

const effects = [
  ["sticker","인물 스티커",Sticker], ["blur","배경 흐림",Blend],
  ["mono","배경 흑백",Contrast], ["poster","컬러 포스터",Palette]
] as const;

export function PhotoEffects({preview}:{preview:(mode:PhotoEffect)=>void}) {
  return <>
    <div className="se-actions se-effects">{effects.map(([mode,name,Icon])=>
      <button key={mode} onClick={()=>preview(mode)}><Icon/>{name}</button>)}</div>
    <p className="se-note">처음 세 효과는 기기에서 AI가 인물을 찾아 편집해요. 그림이나 풍경에는 컬러 포스터를 써 보세요.</p>
  </>;
}

// Remount when the target changes so a new photo never inherits consent.
export function AIRequest({image, generate}:{image:boolean; generate:(prompt:string)=>void}) {
  const [prompt,setPrompt]=useState("");
  const [consent,setConsent]=useState(false);
  return <form className="se-request" onSubmit={event=>{
    event.preventDefault();
    if(!consent || !prompt.trim())return;
    setConsent(false);
    generate(prompt.trim());
  }}>
    <textarea className="se-field" maxLength={400} aria-label="AI 요청"
      placeholder={image?"예) 수채화 느낌으로 바꿔 줘":"예) 분홍색 리본과 별로 꾸민 앨범 표지처럼"}
      value={prompt} onChange={e=>setPrompt(e.target.value)}/>
    <label className="se-consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>
      요청 문장과 {image?"선택한 이미지":"프레임 이미지 및 사진 위치"}를 외부 서비스 fal.ai와 Google에 보내는 데 동의해요.</label>
    <button className="se-primary" disabled={!consent || !prompt.trim()}><Sparkles/>시안 만들기</button>
  </form>;
}

export function PhotoPreview({before,after}:{before:string;after:string}) {
  const [original,showOriginal]=useState(false);
  return <>
    <div className="se-photo-proof"><img src={original?before:after} alt={original?"편집 전 이미지":"편집한 이미지"}/></div>
    <div className="se-compare">
      <button aria-pressed={original} onClick={()=>showOriginal(true)}>편집 전</button>
      <button aria-pressed={!original} onClick={()=>showOriginal(false)}>편집 후</button>
    </div>
  </>;
}
