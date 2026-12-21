import {useEffect, useMemo, useRef, useState, type PointerEvent} from "react";
import {ChevronLeft, ChevronRight, ImagePlus, LockKeyhole, Sparkles, Type} from "lucide-react";
import { normalized, stickers, type Layer } from "./art";
import { describePrompt, promptAssets, promptLimit, referenceLimit, type PromptAsset } from "./prompt";
import { backspaceChip, deleteChip, dropRange, insertPromptPart, readPrompt, setCaret } from "./promptEditor";

const mascots:PromptAsset[]=stickers.map((src,i)=>({id:"s"+i,src,label:"해솔이 "+(i+1),type:"reference"}));
type Props={
  layers:Layer[];target:number;uploads:string[];onUpload:(photos:string[])=>void;
  generate:(prompt:string,references:string[])=>void;
};
type Drag={
  id:number;asset:PromptAsset;x:number;y:number;scroll:number;
  action:"tap"|"scroll"|"drag";
};

export function AIComposer({layers,target,uploads,onUpload,generate}:Props) {
  const image=target>=0;
  const editor=useRef<HTMLDivElement>(null);
  const tray=useRef<HTMLDivElement>(null);
  const file=useRef<HTMLInputElement>(null);
  const caret=useRef<Range|null>(null);
  const gesture=useRef<Drag|null>(null);
  const [ghost,setGhost]=useState<{x:number;y:number;asset:PromptAsset;over:boolean}|null>(null);
  const [draft,setDraft]=useState(()=>describePrompt([]));
  const [consent,setConsent]=useState(false);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(false);
  const [library,setLibrary]=useState(false);
  const collected=useMemo(()=>promptAssets(layers,target,uploads),[layers,target,uploads]);
  const assets=useMemo(()=>new Map([...collected,...mascots].map(a=>[a.id,a])),[collected]);
  const items=library ? mascots : collected;
  const [arrows,setArrows]=useState({left:false,right:false});
  useEffect(()=>{
    const view=window.visualViewport;
    const root=editor.current?.closest<HTMLElement>(".se-ai");
    if(!view || !root)return;
    function fit() {
      const open=view!.scale===1 && innerHeight-view!.height>120;
      root!.classList.toggle("keyboard-open",open);
      root!.style.setProperty("--vv-height",view!.height+"px");
      root!.style.setProperty("--vv-top",view!.offsetTop+"px");
      if(open)root!.querySelector(".se-panel")?.scrollTo(0,0);
    }
    fit();
    view.addEventListener("resize",fit);view.addEventListener("scroll",fit);
    return ()=>{
      view.removeEventListener("resize",fit);view.removeEventListener("scroll",fit);
      root.classList.remove("keyboard-open");
      root.style.removeProperty("--vv-height");root.style.removeProperty("--vv-top");
    };
  },[]);
  function measure(){
    const el=tray.current;
    if(!el)return;
    setArrows({left:el.scrollLeft>1,right:el.scrollLeft+el.clientWidth<el.scrollWidth-2});
  }
  useEffect(()=>{
    const strip=tray.current!;
    strip.scrollLeft=0;measure();
    const observer=new ResizeObserver(measure);
    observer.observe(strip);
    return ()=>observer.disconnect();
  },[library,items.length]);

  function sync(){
    const next=readPrompt(editor.current!,assets);
    setDraft(next);setConsent(false);setError("");
  }
  useEffect(()=>{
    const input=editor.current!;
    function remember() {
      const selection=window.getSelection();
      if(selection?.rangeCount && input.contains(selection.getRangeAt(0).commonAncestorContainer))
        caret.current=selection.getRangeAt(0).cloneRange();
    }
    function remove(e:InputEvent) {
      if(e.inputType!=="deleteContentBackward" || e.isComposing)return;
      const chip=backspaceChip(input);
      if(chip && e.cancelable){e.preventDefault();caret.current=deleteChip(chip);sync();}
    }
    document.addEventListener("selectionchange",remember);
    input.addEventListener("beforeinput",remove);
    return ()=>{
      document.removeEventListener("selectionchange",remember);
      input.removeEventListener("beforeinput",remove);
    };
  },[assets]);

  function insert(asset:PromptAsset,range=caret.current){
    if(asset.type==="local") {setError("네이버 사진은 기기 안에서만 편집할 수 있어요.");return;}
    if(asset.type==="reference" && !draft.references.includes(asset.src) && draft.references.length>=referenceLimit){
      setError("참고 이미지는 최대 5장이에요. 문장에서 하나를 지우면 다른 사진을 넣을 수 있어요.");return;
    }
    caret.current=insertPromptPart(editor.current!,asset,range);
    sync();
  }
  function removeToken(event:React.SyntheticEvent){
    const chip=(event.target as HTMLElement).closest("button")?.closest<HTMLElement>("[data-asset]");
    if(!chip)return;
    event.preventDefault();
    caret.current=deleteChip(chip);
    sync();
  }
  function start(e:PointerEvent<HTMLButtonElement>,asset:PromptAsset){
    if(!e.isPrimary || e.button!==0 || gesture.current)return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    gesture.current={asset,id:e.pointerId,x:e.clientX,y:e.clientY,scroll:tray.current!.scrollLeft,action:"tap"};
  }
  function overEditor(x:number,y:number){
    const box=editor.current!.getBoundingClientRect();
    return x>=box.left-6 && x<=box.right+6 && y>=box.top-6 && y<=box.bottom+6;
  }
  function move(e:PointerEvent<HTMLButtonElement>){
    const g=gesture.current;
    if(!g || g.id!==e.pointerId)return;
    const x=e.clientX,y=e.clientY,dx=x-g.x,dy=y-g.y;
    if(g.action==="tap"){
      if(Math.hypot(dx,dy)<7)return;
      g.action=e.pointerType==="touch" && Math.abs(dx)>Math.abs(dy)*1.6 && (arrows.left||arrows.right) ? "scroll":"drag";
    }
    if(g.action==="scroll" && Math.abs(dy)<48){tray.current!.scrollLeft=g.scroll-dx;return;}
    g.action="drag";
    const over=overEditor(x,y);
    setGhost({asset:g.asset,x,y,over});
    if(over)setCaret(dropRange(editor.current!,x,y));
  }
  function finish(e:PointerEvent<HTMLButtonElement>){
    const g=gesture.current;
    if(!g || g.id!==e.pointerId)return;
    gesture.current=null;setGhost(null);
    if(e.type!=="pointerup")return;
    if(g.action==="tap")insert(g.asset);
    else if(g.action==="drag" && overEditor(e.clientX,e.clientY))
      insert(g.asset,dropRange(editor.current!,e.clientX,e.clientY));
  }
  async function upload(files:File[]){
    if(!files.length)return;
    setLoading(true);setError("");
    const added:string[]=[];
    let warning="";
    for(const item of files){
      if(uploads.length+added.length>=32){warning="참고용 파일은 32개까지 보관해요.";break;}
      try{added.push(await normalized(item));}
      catch{warning="24MB 이하의 JPG, PNG, WebP 파일만 추가했어요.";}
    }
    if(added.length){
      onUpload(added);setLibrary(false);
      requestAnimationFrame(()=>tray.current?.scrollTo({left:tray.current.scrollWidth}));
    }
    setError(warning);setLoading(false);
  }
  const amount=draft.references.length;
  return <form className="ai-compose" onSubmit={event=>{
    event.preventDefault();
    const value=readPrompt(editor.current!,assets);
    if(!value.ready || !consent || loading)return;
    setConsent(false);
    generate(value.text,value.references);
  }}>
    <div className="ai-tools">
      <button type="button" aria-pressed={!library} onClick={()=>setLibrary(false)}>내 에셋 <small>{collected.length}</small></button>
      <button type="button" aria-pressed={library} onClick={()=>setLibrary(true)}>해솔이</button>
      <button className="ai-upload" type="button" disabled={loading} onClick={()=>file.current?.click()}>
        <ImagePlus/>{loading?"불러오는 중":"참고용 추가"}</button>
      <input hidden ref={file} type="file" multiple accept="image/png,image/jpeg,image/webp" aria-label="참고용 이미지 업로드"
        onChange={e=>{const files=Array.from(e.currentTarget.files || []);e.currentTarget.value="";void upload(files);}}/>
    </div>
    <div className="ai-shelf">
      <div className="ai-items" role="group" ref={tray} onScroll={measure} aria-label="AI에 넣을 에셋">
        {!items.length && <button className="ai-empty" type="button" onClick={()=>file.current?.click()}>
          <ImagePlus/>프레임에 놓지 않고 참고할 사진 추가</button>}
        {items.map((asset,position)=>{
          const index=asset.type==="reference" ? draft.references.indexOf(asset.src) : -1;
          return <button type="button" key={asset.id} className="ai-asset" data-kind={asset.type}
            data-used={index>=0} aria-label={asset.label+(asset.type==="local"?" 기기 전용":" 삽입")}
            onContextMenu={e=>e.preventDefault()} onPointerDown={e=>start(e,asset)}
            onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
            onClick={e=>{if(e.detail===0)insert(asset);}}>
            {asset.type==="text"? <><Type/><span>{asset.label}</span></>:<img alt="" src={asset.src} draggable={false}
              loading={position<6?"eager":"lazy"} decoding="async"
              onLoad={event=>event.currentTarget.classList.add("ai-loaded")}/>}
            {asset.type==="local" && <small><LockKeyhole/>기기 전용</small>}
            {asset.type==="original" && <small>원본</small>}
            {index>=0 && <b>{index+1}</b>}
          </button>;
        })}
      </div>
      {arrows.left && <button type="button" className="ai-prev" aria-label="이전 에셋" onClick={()=>tray.current?.scrollBy({left:-tray.current.clientWidth*.72,behavior:"smooth"})}><ChevronLeft/></button>}
      {arrows.right && <button type="button" className="ai-next" aria-label="다음 에셋" onClick={()=>tray.current?.scrollBy({left:tray.current.clientWidth*.72,behavior:"smooth"})}><ChevronRight/></button>}
    </div>
    <div className="ai-entry" data-drop={!!ghost?.over}>
      <div role="textbox" aria-label="AI 요청" aria-multiline="true" contentEditable suppressContentEditableWarning
        className="ai-text" ref={editor} onInput={sync} spellCheck={false}
        data-empty={!draft.text} data-example={image?"예) 원본에 이 모자를 씌워 줘":"예) 이 캐릭터들이 별을 들고 있는 파란 프레임을 그려 줘"}
        onPaste={e=>{
          e.preventDefault();
          const text=e.clipboardData.getData("text/plain").slice(0,promptLimit);
          if(text){caret.current=insertPromptPart(editor.current!,text,caret.current);sync();}
        }}
        onDragOver={e=>e.preventDefault()} onDrop={e=>e.preventDefault()}
        onPointerDown={e=>{if(e.isPrimary && e.button===0)removeToken(e);}}
        onClick={e=>{if(e.detail===0)removeToken(e);}}/>
      <div className="ai-foot">
        <span>{ghost?"넣고 싶은 곳에 놓으세요":"사진을 끌거나 탭해 넣으세요"}</span>
        <span>참고 {amount}/{referenceLimit}</span><span>{draft.text.length}/{promptLimit}</span>
      </div>
    </div>
    {(error || draft.error) && <div className="ai-error" role="alert">{error || draft.error}</div>}
    <label className="se-consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>
      <span>{image?"원본 사진":"프레임과 사진 칸 위치"}{amount?", 참고 이미지 "+amount+"장":""}, 요청 문장을 fal.ai와 Google에 보내는 데 동의해요.</span>
    </label>
    <button className="se-primary" disabled={!consent || !draft.ready || loading}><Sparkles/>시안 만들기</button>
    {ghost && <div className="ai-ghost" style={{left:ghost.x,top:ghost.y}} aria-hidden="true">
      {ghost.asset.type==="text"?<Type/>:<img src={ghost.asset.src} alt=""/>}
    </div>}
  </form>;
}
