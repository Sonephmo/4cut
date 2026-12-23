import { useRef, useState, type PointerEvent, type KeyboardEvent } from "react";
import { RotateCcw } from "lucide-react";
import "./crop.css";

type Rect = {x:number;y:number;w:number;h:number};
type Point = {x:number;y:number};
const corners = [[-1,-1,"왼쪽 위"],[1,-1,"오른쪽 위"],[1,1,"오른쪽 아래"],[-1,1,"왼쪽 아래"]] as const;
const ratios = [["자유",0,0],["1:1",1,1],["4:5",4,5],["3:4",3,4],["4:3",4,3],["16:9",16,9]] as const;
const clamp = (v:number,min:number,max:number)=>Math.min(max,Math.max(min,v));

export function PhotoCrop({src,cancel,apply}:{
  src:string;cancel:()=>void;apply:(value:string,scale:number)=>void;
}){
  const image=useRef<HTMLImageElement>(null);
  const drag=useRef<{id:number;start:Point;box:Rect;handle:number}|null>(null);
  const [size,setSize]=useState({w:0,h:0});
  const [box,setBox]=useState<Rect>({x:0,y:0,w:0,h:0});
  const [ratio,setRatio]=useState(0);
  const [error,setError]=useState("");
  const {w,h}=size;
  function reset(){setRatio(0);setBox({x:0,y:0,w,h})}
  function choose(index:number){
    setRatio(index);
    if(!index)return;
    const [,a,b]=ratios[index];
    const unit=Math.floor(Math.min(w/a,h/b));
    const width=a*unit,height=b*unit;
    setBox({x:Math.round(clamp(box.x+(box.w-width)/2,0,w-width)),
      y:Math.round(clamp(box.y+(box.h-height)/2,0,h-height)),w:width,h:height});
  }
  // Coordinates stay in source pixels across tablet rotation and layout changes.
  function change(start:Rect,handle:number,dx:number,dy:number){
    if(handle<0){
      setBox({...start,x:clamp(start.x+dx,0,w-start.w),y:clamp(start.y+dy,0,h-start.h)});
      return;
    }
    const [sx,sy]=corners[handle];
    const x=start.x+(sx<0?start.w:0),y=start.y+(sy<0?start.h:0);
    const maxW=sx<0?x:w-x, maxH=sy<0?y:h-y;
    const bounds=image.current!.getBoundingClientRect();
    const min=Math.max(1,Math.ceil(Math.min(60,bounds.width/2,bounds.height/2)*w/bounds.width));
    let width=clamp(start.w+sx*dx,min,maxW),height=clamp(start.h+sy*dy,min,maxH);
    if(ratio){
      const [,a,b]=ratios[ratio];
      const units=start.w/a+Math.round(Math.abs(dx)>Math.abs(dy)?sx*dx/a:sy*dy/b);
      const count=clamp(units,Math.ceil(min/Math.min(a,b)),Math.floor(Math.min(maxW/a,maxH/b)));
      width=count*a;height=count*b;
    }
    setBox({x:sx<0?x-width:x,y:sy<0?y-height:y,w:width,h:height});
  }
  function point(e:PointerEvent){
    const b=image.current!.getBoundingClientRect();
    return {x:Math.round((e.clientX-b.left)*w/b.width),y:Math.round((e.clientY-b.top)*h/b.height)};
  }
  function begin(e:PointerEvent,handle:number){
    if(drag.current || e.button!==0)return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current={id:e.pointerId,start:point(e),box,handle};
  }
  function move(e:PointerEvent){
    const d=drag.current;
    if(!d||d.id!==e.pointerId)return;
    const p=point(e);
    change(d.box,d.handle,p.x-d.start.x,p.y-d.start.y);
  }
  function finish(e:PointerEvent){
    if(drag.current?.id!==e.pointerId)return;
    if(e.type==="pointercancel")setBox(drag.current.box);
    drag.current=null;
  }
  function nudge(e:KeyboardEvent,handle:number){
    const dx=Number(e.key==="ArrowRight")-Number(e.key==="ArrowLeft");
    const dy=Number(e.key==="ArrowDown")-Number(e.key==="ArrowUp");
    if(!dx&&!dy)return;
    e.preventDefault();
    const step=(e.shiftKey?10:1)*Math.max(1,ratios[ratio][dx?1:2]);
    change(box,handle,dx*step,dy*step);
  }
  function save(){
    if(box.w===w&&box.h===h){cancel();return}
    try{
      const out=document.createElement("canvas");
      out.width=box.w;out.height=box.h;
      out.getContext("2d")!.drawImage(image.current!,box.x,box.y,box.w,box.h,0,0,box.w,box.h);
      // Keep the cropped image within the previous layer's footprint.
      apply(out.toDataURL("image/png"),Math.min(1,h*box.w/(w*box.h)));
    }catch{setError("사진을 자르지 못했어요. 다시 시도해 주세요.")}
  }
  return <div className="sc">
    <div className="sc-stage">
      <div className="sc-photo" style={{width:w?"min(100cqw, "+100*w/h+"cqh)":"100%",aspectRatio:w?w+"/"+h:undefined}}
        onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
        <img ref={image} src={src} alt="자르기 전 사진" draggable={false} onError={()=>setError("사진을 열 수 없어요.")}
          onLoad={({currentTarget:img})=>{
            const w=img.naturalWidth,h=img.naturalHeight;
            setSize({w,h});setBox({x:0,y:0,w,h});
          }}/>
        {w>0&&<div className="sc-rect" style={{left:box.x/w*100+"%",top:box.y/h*100+"%",width:box.w/w*100+"%",height:box.h/h*100+"%"}}>
          <button className="sc-move" aria-label="자르기 영역 이동" onPointerDown={e=>begin(e,-1)} onKeyDown={e=>nudge(e,-1)}/>
          {corners.map(([x,y,label],i)=><button className="sc-grip" key={label} aria-label={label+" 자르기 모서리"}
            style={{left:x<0?0:"100%",top:y<0?0:"100%",cursor:i%2?"nesw-resize":"nwse-resize"}}
            onPointerDown={e=>begin(e,i)} onKeyDown={e=>nudge(e,i)}/>)}
        </div>}
      </div>
    </div>
    <div className="sc-controls">
      <div className="sc-info"><output>{box.w} × {box.h} px</output><button onClick={reset}><RotateCcw/>초기화</button></div>
      <div className="sc-ratios" role="group" aria-label="자르기 비율">
        {ratios.map(([label,a,b],i)=><button key={label} disabled={w<a||h<b} aria-pressed={ratio===i} onClick={()=>choose(i)}>{label}</button>)}
      </div>
      <p>모서리를 끌어 크기를 바꾸고 안쪽을 끌어 위치를 옮겨요.</p>
      {error&&<p role="alert">{error}</p>}
      <div className="sc-footer"><button onClick={cancel}>취소</button><button className="se-primary" disabled={!box.w} onClick={save}>적용</button></div>
    </div>
  </div>;
}
