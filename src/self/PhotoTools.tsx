import { useEffect, useRef, useState } from "react";
import { Blend, Check, ChevronDown, Contrast, Palette, Sticker } from "lucide-react";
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

export function EditTarget({layers,selected,pick}:{
  layers:Layer[];selected:number;pick:(index:number)=>void;
}) {
  const [expanded,expand]=useState(false);
  const photos=layers.filter(item=>item.kind==="image");
  const chosen=layers[selected];
  if(!photos.length)return null;
  if(chosen?.kind!=="image")return <PhotoStrip layers={layers} selected={selected} pick={pick}/>;
  return <div className="ai-target">
    <div>
      <img src={chosen.value} alt="편집할 원본"/>
      <strong>{chosen.source==="naver"?"네이버 사진":"원본 사진"} {photos.indexOf(chosen)+1}</strong>
      {photos.length>1 && <button type="button" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
        {expanded?"접기":"사진 바꾸기"}<ChevronDown/></button>}
    </div>
    {expanded && <PhotoStrip layers={layers} selected={selected} pick={index=>{pick(index);expand(false);}}/>}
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
