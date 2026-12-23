import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Camera, Check, Copy, Eye, FileImage, Grid2X2, ImagePlus, Images, Layers3, LoaderCircle, LockKeyhole, Paintbrush, Plus, Redo2, Search, ScanFace, Sparkles, Sticker, Trash2, Type, Undo2, X } from "lucide-react";
import { Wordmark } from "../Booth";
import { colors, draw, exportPNG, fonts, hit, imageBlob, initialDesign, keepAboveBackground, layer, load,
  layerOrder, moveLayer, normalized, releaseArt, stickers, type Box, type Design, type Layer, type LayerMove } from "./art";
import { editAI, getStudioConfig, saveFrame, type SearchMode } from "./api";
import { editPhoto, type PhotoEffect } from "./cutout";
import { AIComposer } from "./AIComposer";
import { EditTarget, PhotoEffects, PhotoPreview, PhotoStrip } from "./PhotoTools";
import { CameraCapture } from "./CameraCapture";
import { Crop } from "lucide-react";
import { PhotoCrop } from "./PhotoCrop";
import "./editor.css";
import "./fonts.css";
import "./composer.css";
import { Selection } from "./Selection";
import { NaverSearch } from "./NaverSearch";

const tabs = [["디자인",Grid2X2],["이미지",ImagePlus],["글자",Type],["스티커",Sticker],["AI",Sparkles],["레이어",Layers3]] as const;
const draftKey = "haesol.self.draft.1";
const limit = 32;
const fullMessage = "한 프레임에 최대 32개까지 넣을 수 있어요.";
const readDraft = ():Design => {
  try { return JSON.parse(sessionStorage.getItem(draftKey) || "null") || initialDesign; }
  catch { return initialDesign; }
};
function Swatches({value, onChange}:{value:string;onChange:(s:string)=>void}) {
  return <div className="se-palette">
    {colors.map(color => <button key={color} aria-label={color} aria-pressed={color===value}
      onClick={()=>onChange(color)} style={{background:color}}>{color===value && <Check/>}</button>)}
    <label className="se-custom"><input type="color" aria-label="직접 색 고르기" value={value}
      onChange={e=>onChange(e.target.value)}/></label>
  </div>;
}
function Paper({design, mode="edit", onTouch, onBoxes}:{design:Design;mode?:"edit"|"sample";
  onTouch?:(e:PointerEvent<HTMLCanvasElement>,boxes:Box[])=>void;onBoxes?:(b:Box[])=>void}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const bounds = useRef<Box[]>([]);
  const [fail,setFail] = useState(false);
  useEffect(()=>{
    let active=true;
    void draw(design,mode,3).then(({result,boxes})=>{
      if(!active || !ref.current) return;
      setFail(false);
      const canvas=ref.current;
      canvas.width=result.width; canvas.height=result.height;
      canvas.getContext("2d")!.drawImage(result,0,0);
      bounds.current=boxes;
      onBoxes?.(boxes);
    }).catch(()=>{if(active)setFail(true);});
    return ()=>{active=false;};
  },[design,mode,onBoxes]);
  const handler=(e:PointerEvent<HTMLCanvasElement>)=>onTouch?.(e,bounds.current);
  return <><canvas width={287} height={432} aria-label="셀프 프레임 미리보기"
    ref={ref} onPointerDown={handler} onPointerMove={handler} onPointerCancel={handler} onPointerUp={handler}/>
    {fail && <span role="alert">이미지를 열 수 없어요.</span>}</>;
}
function Modal({title, close, children}:{title:string;close?:()=>void;children:ReactNode}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(()=>{ const d=dialog.current!;d.showModal();return ()=>d.close(); },[]);
  return <dialog className="se-modal" ref={dialog} aria-label={title}
    onCancel={e=>{e.preventDefault();close?.();}}>
    <header><h2>{title}</h2>{close && <button onClick={close} aria-label="닫기"><X/></button>}</header>
    {children}
  </dialog>;
}
function label(l:Layer) {
  if(l.source==="naver")return "검색한 이미지";
  return l.kind==="text" ? l.value || "빈 글자" : l.kind==="image" ? "내 이미지" : "해솔이 스티커";
}
function textColor(background:string) {
  const [r,g,b]=[1,3,5].map(i=>parseInt(background.slice(i,i+2),16)/255)
    .map(c=>c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b<.2 ? "#ffffff" : "#181923";
}
export function Editor({onBack}:{onBack:()=>void}) {
  const [design,setDesign]=useState(readDraft);
  const [past,setPast]=useState<Design[]>([]);
  const [future,setFuture]=useState<Design[]>([]);
  const [tab,setTab]=useState(0);
  const [selected,select]=useState(-1);
  const [boxes,setBoxes]=useState<Box[]>([]);
  const transform=useRef<{start:Design;changed:boolean}|null>(null);
  const [naver,setNaver]=useState<SearchMode>();
  const [searching,setSearching]=useState(false);
  const [ai,setAI]=useState(false);
  const [uploads,setUploads]=useState<string[]>([]);
  const [aiMode,setAIMode]=useState<"image"|"frame">("image");
  const [candidate,setCandidate]=useState<{design:Design;index?:number}|null>(null);
  const [busy,setBusy]=useState("");
  const [error,setError]=useState("");
  const [draftError,setDraftError]=useState(false);
  const [modal,setModal]=useState<"preview"|"publish"|"saved"|"reset"|"camera"|"crop"|null>(null);
  const [title,setTitle]=useState("");
  const input=useRef<HTMLInputElement>(null);
  const controls=useRef<HTMLDivElement>(null);
  const drag=useRef<{id:number;start:Design;index:number;x:number;y:number;changed:boolean}|null>(null);
  const coalesce=useRef({name:"",time:0});
  const {layers}=design;
  const order=layerOrder(layers);
  const topmost=order[order.length-1]===selected;
  const bottommost=order[0]===selected;
  const chosen=layers[selected];
  const photos=<PhotoStrip layers={layers} selected={selected} pick={select}/>;
  const hasSearchImage=layers.some(l=>l.source==="naver");
  useEffect(()=>{getStudioConfig().then(config=>{setAI(config.ai);setNaver(config.naver);}).catch(()=>setAI(false));},[]);
  useEffect(()=>{
    if(modal==="saved") return;
    const save = ()=>{
      // Only the resized, re-encoded photos are included in this tab's draft.
      const draft = hasSearchImage ? {...design,layers:layers.filter(l=>!l.source)} : design;
      try { sessionStorage.setItem(draftKey,JSON.stringify(draft));setDraftError(false); }
      catch { try {sessionStorage.removeItem(draftKey);}catch{} setDraftError(true); }
    };
    const timer=setTimeout(save,350);
    window.addEventListener("pagehide",save);
    return ()=>{clearTimeout(timer);window.removeEventListener("pagehide",save);};
  },[design,modal,hasSearchImage]);
  useEffect(()=>{
    if(tab===5 && selected>=0) {
      controls.current?.querySelector(".se-layers button[aria-pressed=true]")?.scrollIntoView({block:"nearest"});
    } else controls.current?.scrollTo(0,0);
  },[tab,selected,chosen?.zIndex]);
  useEffect(()=>{
    if (!error) return;
    const timer=setTimeout(()=>setError(""),6000);return ()=>clearTimeout(timer);
  },[error]);

  function remember(prev:Design) {
    setPast(p=>[...p.slice(-29),prev]);setFuture([]);
    coalesce.current={name:"",time:0};
  }
  function update(next:Design,name="") {
    const now=Date.now();
    if(!name || name!==coalesce.current.name || now-coalesce.current.time>650) remember(design);
    coalesce.current={name,time:now};
    setDesign(next);
  }
  function patch(values:Partial<Layer>, group="") {
    update({...design,layers:layers.map((l,i)=>i===selected ? {...l,...values} : l)}, group && group+selected);
  }
  function remove() {
    update({...design,layers:layers.filter((_,i)=>i!==selected)});select(-1);
  }
  function openImageAI() {
    if(chosen?.kind!=="image") select(layers.findIndex(l=>l.kind==="image"));
    setTab(4);setAIMode("image");
  }
  function adjust(values:Partial<Layer>, group?:string) {
    if(!group) { patch(values); return; }
    const step=group.split(":")[1];
    if(step==="begin"){transform.current={start:design,changed:false};return;}
    const gesture=transform.current;
    if(!gesture)return;
    if(step==="move") {
      gesture.changed=true;
      const start=gesture.start;
      setDesign({...start,layers:start.layers.map((l,i)=>i===selected?{...l,...values}:l)});
      return;
    }
    if(step==="cancel")setDesign(gesture.start);
    else if(gesture.changed)remember(gesture.start);
    transform.current=null;
  }
  function activate(index:number) {
    select(index);
    const item=layers[index];
    if(item) setTab(item.kind==="image"?1:item.kind==="text"?2:3);
  }
  function insert(...items:Layer[]) {
    if(layers.length+items.length>limit) {setError(fullMessage);return;}
    const l=items[items.length-1];
    update({...design,layers:[...layers,...items]});select(layers.length+items.length-1);
    setTab(l.kind==="image"?1:l.kind==="text"?2:3);
  }
  async function addPhotos(files:(File|string)[],source?:Layer["source"]) {
    const added:Layer[]=[];
    const existing=layers.filter(l=>l.kind==="image").length;
    let failure="";
    for(const file of files) {
      if(layers.length+added.length>=limit) { failure=fullMessage;break; }
      try {
        const value=typeof file==="string"?file:await normalized(file);
        const image=await load(value);
        const size=Math.max(5,Math.min(92,Math.round(112*image.naturalWidth/image.naturalHeight)));
        const position=(existing+added.length)%9;
        const x=[143.5,238,49][position%3], y=364-120*Math.floor(position/3);
        added.push({...layer("image",value,size,x,y),source});
      } catch(err) {
        failure=err instanceof Error?err.message:"이미지를 열 수 없어요.";
      }
    }
    if(added.length)insert(...added);
    if(failure)setError((files.length>1 ? (files.length-added.length)+"개를 추가하지 못했어요. ":"")+failure);
  }
  function reorder(step:LayerMove) {
    const next=moveLayer(layers,selected,step);
    if(next!==layers)update({...design,layers:next});
  }
  function historyMove(back:boolean) {
    const stack=back?past:future;
    if(!stack.length)return;
    (back?setFuture:setPast)(p=>[...p,design]);
    (back?setPast:setFuture)(stack.slice(0,-1));
    setDesign(stack[stack.length-1]);select(-1);coalesce.current.name="";
  }
  function touch(e:PointerEvent<HTMLCanvasElement>,boxes:Box[]) {
    const rect=e.currentTarget.getBoundingClientRect();
    const x=(e.clientX-rect.left)*287/rect.width, y=(e.clientY-rect.top)*432/rect.height;
    if(e.type==="pointerdown" && !drag.current && e.button===0) {
      let index=-1;
      for(let n=order.length-1;n>=0;n--){
        const i=order[n];
        if(i!=="photos" && boxes[i] && hit(layers[i],boxes[i],x,y,i===selected)){index=i;break;}
      }
      if(index<0){select(-1);setTab(0);return;}
      e.currentTarget.setPointerCapture(e.pointerId);
      activate(index);
      drag.current={id:e.pointerId,start:design,index,x,y,changed:false};
      return;
    }
    const d=drag.current;
    if(!d || d.id!==e.pointerId) return;
    if(e.type==="pointercancel" && d.changed) {
      setDesign(d.start);
      setPast(p=>p.slice(0,-1));
    }
    if(e.type!=="pointermove"){drag.current=null;return;}
    if(!d.changed) {
      if(Math.hypot(x-d.x,y-d.y)<1)return;
      d.changed=true;remember(d.start);
    }
    const l=d.start.layers[d.index];
    const nx=Math.min(287,Math.max(0,l.x+x-d.x)),ny=Math.min(432,Math.max(0,l.y+y-d.y));
    setDesign({...d.start,layers:d.start.layers.map((a,i)=> i===d.index ?
      {...l,x:Math.abs(nx-143.5)<2?143.5:nx,y:ny}:a)});
  }
  async function work(message:string,fn:()=>Promise<void>) {
    if(busy)return;
    setBusy(message);setError("");
    try { await fn(); }
    catch(err) {setError(err instanceof Error && /[가-힣]/.test(err.message)?err.message:"작업을 마치지 못했어요. 다시 시도해 주세요.");}
    finally {setBusy("");}
  }
  function suggestPhoto(value:string) {
    const next=layers.map((l,i)=>i===selected?{...l,value}:l);
    setCandidate({design:{...design,layers:next},index:selected});
  }
  function previewEffect(mode:PhotoEffect) {
    void work("이 기기에서 사진을 편집하고 있어요",async()=>{
      suggestPhoto(await editPhoto(await load(chosen.value),mode));
    });
  }
  async function generate(prompt:string, references:string[]) {
    const one=aiMode==="image";
    if(!ai || (one && chosen?.kind!=="image"))return;
    const foreground=layers.filter((l,i)=>keepAboveBackground(l,boxes[i]));
    const source=one ? await imageBlob(chosen.value) :
      await exportPNG({...design,layers:layers.filter(l=>!foreground.includes(l))},true);
    const result=await editAI(aiMode,prompt,source,references);
    const value=await normalized(result,one?1024:1728);
    if(one)suggestPhoto(value);
    else setCandidate({design:{...design,artwork:value,layers:foreground}});
  }
  async function publish() {
    const saved=await saveFrame(title.trim(),await exportPNG(design));
    setTitle(saved.name);setModal("saved");
    setDesign(initialDesign);setUploads([]);setPast([]);setFuture([]);select(-1);
    try {sessionStorage.removeItem(draftKey);}catch{}
    releaseArt();
  }
  function panel() {
    if(tab===0) return <>
      <div className="se-heading"><h2>배경색</h2><button onClick={()=>setModal("reset")}>새로 만들기</button></div>
      <Swatches value={design.background}
        onChange={background=>update({...design,background,artwork:undefined},"color")}/>
      {design.artwork && <p>색을 바꾸면 AI 배경이 교체돼요.</p>}
      <button className="se-design-ai" onClick={()=>{setTab(4);setAIMode("frame");}}>
        <Sparkles/>AI로 프레임 디자인</button>
    </>;
    if(tab===1) return <>
      <h2>이미지 추가</h2>
      <div className="se-sources">
        <button className="se-upload" onClick={()=>layers.length>=limit?setError(fullMessage):input.current?.click()}>
          <ImagePlus/>이미지 업로드</button>
        <button className="se-upload se-capture" onClick={()=>layers.length>=limit?setError(fullMessage):setModal("camera")}>
          <Camera/>이미지 촬영</button>
        {naver && <button className="se-upload se-search" aria-label="네이버 이미지 검색" onClick={()=>{
          if(layers.length>=limit && naver==="import"){setError(fullMessage);return;}
          setSearching(true);
        }}><Search/>네이버 검색</button>}
      </div>
      {photos}
      {chosen?.kind==="image" ? <>
        <div className="se-actions">
          <button onClick={()=>setModal("crop")}><Crop/>사진 자르기</button>
          <button onClick={openImageAI}><Sparkles/>AI로 이미지 편집</button>
        </div>
        <h2>배경 제거</h2>
        <div className="se-actions">{(["person","plain"] as const).map(mode=>
          <button key={mode} onClick={()=>work("이 기기에서 배경을 지우고 있어요",async()=>{
            const value=await editPhoto(await load(chosen.value),mode);patch({value});
          })}>{mode==="person"?<><ScanFace/>인물</>:<><Paintbrush/>단색 배경</>}</button>)}
        </div>
      </>: <p>JPG, PNG, WebP를 여러 장 올릴 수 있어요. 사진을 고르면 배경을 지우거나 AI로 편집할 수 있어요.</p>}
    </>;
    if(tab===2) return <>
      <div className="se-heading"><h2>글자 꾸미기</h2>
        <button onClick={()=>insert(layer("text","새 글자",23,144,374,0,textColor(design.background)))}><Plus/>글자 추가</button></div>
      {chosen?.kind==="text" ? <>
        <input className="se-field" aria-label="글자 내용" value={chosen.value} placeholder="문구를 입력하세요" maxLength={60}
          onFocus={e=>e.target.select()} onChange={e=>patch({value:e.target.value},"text")}/>
        <Swatches value={chosen.color} onChange={color=>patch({color},"textColor")}/>
        <div className="se-fonts" role="group" aria-label="글꼴 선택">{fonts.map(([family,name,style],i)=>
          <button key={name} aria-label={name} aria-pressed={i===chosen.font} onClick={()=>patch({font:i})}>
            <span aria-hidden="true" style={{fontFamily:'"'+family+'", "Pretendard Variable", sans-serif',fontWeight:i===0?850:400}}>
              {chosen.value.trim() && chosen.value!=="새 글자"?chosen.value:"해솔네컷"}
            </span>
            <small>{name} · {style}</small>
          </button>)}</div>
      </>:<p>글자를 추가하거나 프레임에서 문구를 눌러 편집해 보세요.</p>}
    </>;
    if(tab===3) return <>
      <h2>해솔이 스티커</h2><div className="se-stickers">{stickers.map((src,i)=>
        <button key={src} onClick={()=>insert(layer("sticker",src,70))}><img src={src} alt={"해솔이 "+(i+1)} loading="lazy"/></button>)}</div>
    </>;
    if(tab===4) {
      const image=aiMode==="image";
      return <>

        <div className="se-actions se-modes">
          <button aria-pressed={!image} onClick={()=>setAIMode("frame")}>프레임 디자인</button>
          <button aria-pressed={image} onClick={openImageAI}>이미지 편집</button>
        </div>
        {image && <EditTarget layers={layers} selected={selected} pick={select}/>}
        {image && chosen?.kind!=="image" ?
          <button className="se-link" onClick={()=>setTab(1)}><FileImage/>편집할 이미지 추가하기</button>:
          <>
            {!image && <p className="ai-tip">사진 칸을 비워 두고 배경을 꾸며요. 참고할 사진만 문장에 넣어 주세요.</p>}
            {ai ? <AIComposer key={image?"image"+selected:"frame"} layers={layers} target={image?selected:-1}
                uploads={uploads} onUpload={added=>setUploads(prev=>[...prev,...added])}
                generate={(prompt,refs)=>void work("AI가 시안을 만들고 있어요",()=>generate(prompt,refs))}/>
                : <p className="se-info">{image?"문장으로 편집하는 기능은":"AI 프레임 디자인은"} 운영자가 외부 AI를 켜면 열려요.</p>}
            {image && <><h2>기기에서 편집</h2><PhotoEffects preview={previewEffect}/></>}
          </>}
      </>;
    }
    return <>
      <h2>레이어</h2>
      <p className="se-layer-tip">촬영 사진 아래에 둔 요소는 사진 칸 밖에서만 보여요.</p>
      <div className="se-layers">{order.slice().reverse().map(i=>{
        if(i==="photos")return <div key="photos" className="se-plane se-shots">
          <Images/><span>촬영 사진</span><small>4칸</small>
        </div>;
        const l=layers[i];
        return <button key={i} aria-pressed={i===selected} onClick={()=>select(i)} onDoubleClick={()=>activate(i)}>
          {l.kind==="text"?<Type/>:<img src={l.value} alt=""/>}<span>{label(l)}</span>
        </button>;
      })}
        <div className="se-plane">
          {design.artwork ? <img src={design.artwork} alt=""/> : <i style={{background:design.background}}/>}
          <span>배경</span><small><LockKeyhole/>고정</small>
        </div>
      </div>
      {chosen && <button className="se-link" onClick={()=>activate(selected)}>선택한 요소 편집</button>}
    </>;
  }

  const alert=error && <p role="alert" className="se-alert">{error}</p>;
  const close=busy ? undefined : ()=>{setModal(null);setCandidate(null);setError("");};
  return <main className={tab===4?"se se-ai":"se"}>
    <header className="se-top">
      <button onClick={onBack} aria-label="시작 화면"><ArrowLeft/><Wordmark/></button>
      <div className="se-history">
        <button aria-label="실행 취소" disabled={!past.length} onClick={()=>historyMove(true)}><Undo2/></button>
        <button aria-label="다시 실행" disabled={!future.length} onClick={()=>historyMove(false)}><Redo2/></button>
      </div>
      <button className="se-preview" aria-label="미리보기" onClick={()=>setModal("preview")}><Eye/><span>미리보기</span></button>
      <button className="se-primary" onClick={()=>setModal("publish")}>저장하기</button>
    </header>
    <section className="se-stage">
      <div className="se-paper"><Paper design={design} onBoxes={setBoxes} onTouch={touch}/>
        {chosen && boxes[selected] && <Selection item={chosen} box={boxes[selected]} change={adjust} remove={remove}
          reorder={reorder} topmost={topmost} bottommost={bottommost}
          crop={chosen.kind==="image" ? ()=>setModal("crop") : undefined}
          ai={chosen.kind==="image" ? openImageAI : undefined}/>}
      </div>
      <p aria-live="polite">{draftError ? "저장 공간이 부족해요. 이 창을 닫으면 작업이 사라져요."
        : (chosen?.zIndex ?? 1)<0 ? "사진 뒤에 있어요. 사진 칸 밖으로 옮기면 보여요."
        : hasSearchImage ? "검색한 사진은 새로고침하면 사라져요" : "사진 칸 위로도 장식을 옮길 수 있어요"}</p>
    </section>
    <aside>
      <nav>{tabs.map(([name,Icon],i)=><button key={i} aria-pressed={tab===i}
        onClick={()=>{
          if(i===4 && (!ai || chosen?.kind==="image" || layers.some(l=>l.kind==="image")))return openImageAI();
          if(i===4)setAIMode("frame");
          if(i===0)select(-1);
          setTab(i);
        }}><Icon/>{name}</button>)}</nav>
      <div className="se-panel" key={tab} ref={controls}>
        {panel()}
        {chosen && tab!==4 && <div className="se-transform">
          <div className="se-heading"><h2>크기와 위치</h2>
            <div>
              <button aria-label="뒤로 보내기" disabled={bottommost} onClick={()=>reorder(-1)}><ArrowDown/></button>
              <button aria-label="앞으로 가져오기" disabled={topmost} onClick={()=>reorder(1)}><ArrowUp/></button>
              <button aria-label="복제" onClick={()=>insert({...chosen,x:Math.min(272,chosen.x+12),y:Math.min(420,chosen.y+12)})}><Copy/></button>
              <button aria-label="삭제" onClick={remove}><Trash2/></button>
            </div></div>
          <label>크기<input type="range" min={5} max={chosen.kind==="text"?94:360} value={chosen.size}
            onChange={e=>patch({size:Number(e.target.value)},"size")}/><output>{chosen.size}</output></label>
          <label>회전<input type="range" min={-180} max={180} value={chosen.angle}
            onChange={e=>patch({angle:Number(e.target.value)},"angle")}/><output>{chosen.angle}°</output></label>
          <button className="se-link" onClick={()=>patch({x:143.5,y:364})}>아래쪽 가운데로 이동</button>
        </div>}
      </div>
    </aside>
    <input hidden ref={input} type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={e=>{
      const files=Array.from(e.target.files || []);e.target.value="";
      if(files.length)void work("이미지를 불러오고 있어요",()=>addPhotos(files));
    }}/>
    {modal==="crop" && chosen?.kind==="image" && <Modal title="사진 자르기" close={close}>
      <PhotoCrop src={chosen.value} cancel={()=>setModal(null)} apply={(value,ratio)=>{
        patch({value,size:Math.max(5,Math.round(chosen.size*ratio))});
        setModal(null);
      }}/>
    </Modal>}
    {modal==="camera" && <CameraCapture close={()=>setModal(null)}
      add={value=>{setModal(null);void work("사진을 추가하고 있어요",()=>addPhotos([value]));}}/>}
    {searching && naver && <NaverSearch mode={naver} close={()=>setSearching(false)}
      add={value=>{setSearching(false);void work("사진을 추가하고 있어요",()=>addPhotos([value],"naver"));}}/>}
    {!modal && !candidate && alert}
    {modal==="reset" && <Modal title="빈 프레임으로 시작할까요?" close={close}>
      <p>지금까지 꾸민 내용은 실행 취소로 복원할 수 있어요.</p>
      <button className="se-primary" onClick={()=>{update(initialDesign);setUploads([]);select(-1);close?.();}}>새로 만들기</button>
    </Modal>}
    {(modal==="preview" || candidate) && <Modal title={candidate?"AI 시안":"인화 미리보기"} close={close}>
      {candidate?.index!==undefined ?
        <PhotoPreview before={layers[candidate.index].value} after={candidate.design.layers[candidate.index].value}/> :
        <>
          <div className="se-proof"><Paper design={candidate?.design || design} mode="sample"/></div>
          <p>예시 사진은 저장되지 않아요.</p>
        </>}
      {candidate ? <div className="se-actions"><button onClick={close}>취소</button>
        <button className="se-primary" onClick={()=>{
          update(candidate.design);setCandidate(null);
          select(candidate.index ?? -1);setTab(candidate.index===undefined?0:1);
        }}>적용하기</button></div>
        :<button className="se-primary" onClick={()=>setModal("publish")}>저장하기</button>}
    </Modal>}
    {modal==="publish" && <Modal title="게시판에 올리기" close={close}>
      <form onSubmit={e=>{e.preventDefault();if(title.trim())void work("프레임을 올리고 있어요",publish);}}>
        <label>프레임 이름<input className="se-field" type="text" maxLength={30} value={title} onChange={e=>setTitle(e.target.value)}
          disabled={!!busy} autoComplete="off" placeholder="예) 여름날의 해솔이" required/></label>
        <p>프레임과 이름은 행사 종료 후 운영자가 삭제할 때까지 누구나 보고 사용할 수 있어요. 실명이나 연락처는 적지 말고, 공개해도 되는 이미지만 사용해 주세요.</p>
        {alert}
        <button className="se-primary" type="submit" disabled={!!busy || !title.trim()}>{busy || "공개 게시판에 저장"}</button>
      </form>
    </Modal>}
    {modal==="saved" && <Modal title="프레임을 올렸어요">
      <p>키오스크에서 셀프 프레임을 누르고 <b>‘{title}’</b>을 검색해 보세요.</p>
      <button className="se-primary" onClick={()=>location.replace("/self/board")}>게시판에서 보기</button>
      <button className="se-link" onClick={()=>location.replace("/self/")}>처음으로</button>
    </Modal>}
    {busy && !modal && <Modal title={busy}><LoaderCircle className="se-spinner"/></Modal>}
  </main>;
}
