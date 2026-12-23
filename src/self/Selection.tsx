import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ArrowDown, ArrowUp, FlipHorizontal2, RotateCw, RotateCwSquare, Sparkles, Trash2 } from "lucide-react";
import { BASIC_FRAME } from "../lib/composeCanvas";
import type { Box, Layer, LayerMove } from "./art";
import "./selection.css";
import { Crop } from "lucide-react";

type Props = {
  item: Layer;
  box: Box;
  change: (patch: Partial<Layer>, group?: string) => void;
  remove: () => void;
  reorder: (move:LayerMove) => void;
  topmost: boolean;
  bottommost: boolean;
  ai?: () => void;
  crop?: () => void;
};
type Point = { x: number; y: number };
type Gesture = {
  id: number;
  kind: "resize" | "rotate";
  start: Point;
  item: Layer;
  vector: Point;
  center: Point;
  scale: number;
  side: number;
};
const corners = [[-1,-1,"왼쪽 위"],[1,-1,"오른쪽 위"],[1,1,"오른쪽 아래"],[-1,1,"왼쪽 아래"]] as const;
const sides = [[0,-1],[0,1],[-1,0],[1,0]] as const;
const rad = Math.PI / 180;
const clamp = (n:number, min:number, max:number) => Math.min(max, Math.max(min,n));
const angle = (n:number) => (Math.round(n) + 540) % 360 - 180;

export function Selection({item,box,change,remove,ai,crop,reorder,topmost,bottommost}:Props) {
  const host = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [scene, setScene] = useState({w:0, h:0, x:0, y:0, scale:0});
  useLayoutEffect(() => {
    const el = host.current!;
    const paper = el.parentElement!.querySelector("canvas");
    if (!paper) return;
    const measure = () => {
      const bounds = el.getBoundingClientRect(), canvas = paper.getBoundingClientRect();
      setScene({w:bounds.width,h:bounds.height,x:canvas.left-bounds.left,y:canvas.top-bounds.top,
        scale:canvas.width/BASIC_FRAME.width});
    };
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(el);
    observer.observe(paper);
    return () => observer.disconnect();
  },[]);

  // Keep screen controls finger-sized at every canvas scale.
  const cx = scene.x + item.x*scene.scale, cy = scene.y + item.y*scene.scale;
  const w = Math.max(48,box.w*scene.scale+10), h = Math.max(48,box.h*scene.scale+10);
  const c = Math.cos(item.angle*rad), s = Math.sin(item.angle*rad);
  const rotate = (x:number,y:number) => ({x:x*c-y*s, y:x*s+y*c});
  function position(x:number,y:number) {
    const v = rotate(x,y);
    return {x:cx+v.x, y:cy+v.y};
  }
  // At the edge of the paper, separate clipped handles and keep the middle
  // available to the canvas drag gesture, even for tiny stickers.
  const points:Point[] = [];
  function fit(p:Point) {
    const edge = points.length === 4 ? 22 : 9;
    const x = clamp(p.x,edge,scene.w-edge), y = clamp(p.y,edge,scene.h-edge);
    if (!scene.scale) return {x,y};
    for (let r=0; r<=128; r+=8) {
      for (const [dx,dy] of sides) {
        const a=x+dx*r, b=y+dy*r;
        if (a<edge || a>scene.w-edge || b<edge || b>scene.h-edge || Math.hypot(a-cx,b-cy)<30) continue;
        if (points.every(q=>Math.hypot(q.x-a,q.y-b)>=44)) return {x:a,y:b};
      }
    }
    return {x,y};
  }
  for (const [x,y] of corners) points.push(fit(position(x*w/2,y*h/2)));
  // Keep the rotation handle on the same side throughout a drag.
  const stems = sides.map(([x,y]) => {
    const from = position(x*w/2,y*h/2);
    const end = position(x*(w/2+37),y*(h/2+37));
    const to = fit(end);
    return {from,to,penalty:Math.hypot(end.x-to.x,end.y-to.y)};
  });
  const side = gesture.current?.side ?? stems.reduce((best,v,i) => v.penalty < stems[best].penalty ? i : best,0);
  const {from,to} = stems[side];
  const edges = [...points,to].map(p=>p.y);
  const above = Math.min(...edges)-80, below = Math.max(...edges)+28;
  const top = above>=2 || (below>scene.h-54 && cy>=scene.h/2) ? Math.max(2,above) : Math.min(scene.h-54,below);
  const behind = (item.zIndex ?? 1)<0;
  const photoAction = behind ? "사진 앞으로 가져오기" : "사진 뒤로 보내기";
  const half = Math.min(scene.w-4,8+44*(5+Number(!!ai)+Number(!!crop))+78)/2;
  const left = clamp(cx,half+2,scene.w-half-2) - half;
  const limit = item.kind==="text" ? 94 : 360;

  function begin(e:PointerEvent, corner?:number) {
    if (gesture.current || !e.isPrimary || e.button!==0) return;
    e.preventDefault();
    const rect = host.current!.getBoundingClientRect();
    const [x,y] = corners[corner ?? 0];
    const kind = corner===undefined ? "rotate" : "resize";
    e.currentTarget.setPointerCapture(e.pointerId);
    gesture.current = {
      id:e.pointerId,kind,item,side,scale:scene.scale,start:{x:e.clientX,y:e.clientY},
      center:{x:rect.left+cx,y:rect.top+cy},vector:rotate(x*box.w,y*box.h),
    };
    change({},kind+":begin");
  }
  function move(e:PointerEvent) {
    const d = gesture.current;
    if (!d || d.id!==e.pointerId) return;
    const {start,center,vector:v,item:l} = d;
    if (d.kind==="rotate") {
      const a = Math.atan2(start.y-center.y,start.x-center.x);
      const b = Math.atan2(e.clientY-center.y,e.clientX-center.x);
      change({angle:angle(l.angle+(b-a)/rad)},"rotate:move");
      return;
    }
    // Project the pointer displacement onto the rotated diagonal. The other
    // corner stays fixed, and the original aspect ratio is preserved.
    const dot = (e.clientX-start.x)*v.x+(e.clientY-start.y)*v.y;
    const factor = 1+dot/((v.x*v.x+v.y*v.y)*d.scale);
    const size = clamp(Math.round(l.size*factor),5,limit);
    const offset = (size/l.size-1)/2;
    change({size,x:clamp(l.x+v.x*offset,0,BASIC_FRAME.width),
      y:clamp(l.y+v.y*offset,0,BASIC_FRAME.height)},"resize:move");
  }
  function finish(e:PointerEvent) {
    const d = gesture.current;
    if (!d || d.id!==e.pointerId) return;
    gesture.current = null;
    change({},d.kind+(e.type==="pointerup"?":end":":cancel"));
  }
  function nudge(e:KeyboardEvent,rotate:boolean) {
    const delta = ["ArrowUp","ArrowRight"].includes(e.key)?1:["ArrowDown","ArrowLeft"].includes(e.key)?-1:0;
    if (!delta) return;
    e.preventDefault();
    const step = delta*(e.shiftKey ? 10 : 1);
    change(rotate?{angle:angle(item.angle+step)}:{size:clamp(item.size+step,5,limit)});
  }
  const handlers = {onPointerMove:move,onPointerUp:finish,onPointerCancel:finish,onLostPointerCapture:finish};

  return <div className="se-selection" data-behind={behind} ref={host}>
    {scene.scale>0 && <>
      <div className="se-outline" style={{left:cx-w/2,top:cy-h/2,width:w,height:h,transform:"rotate("+item.angle+"deg)"}}/>
      <svg aria-hidden="true" width="100%" height="100%">
        <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="currentColor" strokeWidth={1.5}/>
      </svg>
      {points.map((p,i) => <div key={i} className="se-handle" role="slider" tabIndex={0}
        aria-label={corners[i][2]+" 모서리 크기 조절"} aria-valuenow={item.size} aria-valuemin={5} aria-valuemax={limit}
        style={{left:p.x,top:p.y,cursor:i%2 ? "nesw-resize":"nwse-resize"}}
        onPointerDown={e=>begin(e,i)} onKeyDown={e=>nudge(e,false)} {...handlers}/>)}
      <div className="se-handle se-turn" role="slider" tabIndex={0} aria-label="회전 핸들"
        aria-valuenow={item.angle} aria-valuemin={-180} aria-valuemax={180}
        style={{left:to.x,top:to.y}} onPointerDown={e=>begin(e)} onKeyDown={e=>nudge(e,true)} {...handlers}>
        <RotateCw aria-hidden="true"/>
      </div>
      <div className="se-float" role="group" aria-label="선택한 요소 편집" style={{left,top,width:2*half}}>
        <button type="button" aria-label="오른쪽으로 90도 회전" title="90도 회전" onClick={()=>change({angle:angle(item.angle+90)})}><RotateCwSquare/></button>
        <button type="button" aria-label="좌우 반전" title="좌우 반전" aria-pressed={!!item.flip} onClick={()=>change({flip:!item.flip})}><FlipHorizontal2/></button>
        {crop && <button type="button" aria-label="자르기" title="사진 자르기" onClick={crop}><Crop/></button>}
        {ai && <button type="button" className="se-spark" aria-label="AI로 편집" title="AI로 편집" onClick={ai}><Sparkles/></button>}
        <button type="button" aria-label="한 칸 위로" title="한 칸 위로" disabled={topmost} onClick={()=>reorder(1)}><ArrowUp/></button>
        <button type="button" aria-label="한 칸 아래로" title="한 칸 아래로" disabled={bottommost} onClick={()=>reorder(-1)}><ArrowDown/></button>
        <button type="button" className="se-photo-order" aria-label={photoAction} title={photoAction}
          onClick={()=>reorder("acrossPhotos")}>{behind?"사진 앞으로":"사진 뒤로"}</button>
        <button type="button" aria-label="선택한 요소 삭제" title="삭제" onClick={remove}><Trash2/></button>
      </div>
    </>}
  </div>;
}
