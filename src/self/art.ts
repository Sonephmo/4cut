import { BASIC_FRAME } from "../lib/composeCanvas";

export const fonts = [
  // Drafts store the array index. Append new families without reordering.
  ["Pretendard Variable","프리텐다드","기본"], ["Gowun Dodum","고운돋움","담백한 돋움"],
  ["Animal Crossing Logo","화양연화","감성"], ["Eulyoo1945","을유1945","고전"],
  ["BlackHanSans","검은고딕","포스터"],
  ["Galmuri11","갈무리11","픽셀"],
  ["Jua","주아","말랑한 간판"],
  ["NanumBrushScript","나눔손글씨 붓","붓글씨"],
  ["Gugi","구기","레트로 미래"],
  ["Gaegu","개구","연필 낙서"],
  ["SongMyung","송명","문학"],
  ["KirangHaerang","기랑해랑","오린 종이"],
  ["SingleDay","싱글데이","다이어리"],
  ["BlackAndWhitePicture","흑백사진","빈티지 인쇄"],
] as const;
export const colors = ["#1d4dfa","#ffffff","#181923","#ffc6da","#fe5465","#ffe371","#a5e6cd","#90d5ff","#bcabff"];
export const stickers = ["/design-assets/mascots/haesol.png",
  ...["image 108","image 109","image 110","image 111","image 113",
    "AI_1","AI_2","AI_3","AI_5","AI_7","data_2","data_7","DH_4",
    "mc_6","mc_6-1","mc_6-2","mc_6-3","mc_6-4","mc_6-5","nurse_7","nurse_8","nurse_8-1","nurse_8-2",
    "경영1","경영2","디보1","바식1","바식2","상심2","세유1","세유2","시스템1","시스템2","약학1","약학2"
  ].map(file => "/design-assets/haesol/" + file + ".svg")];
export type Layer = {
  kind:"text"|"image"|"sticker"; value:string; x:number; y:number; size:number; angle:number;
  font:number; color:string; flip?:boolean; source?:"naver"; zIndex?:number;
};
export type Design = { background:string; layers:Layer[]; artwork?:string };
export const layer = (kind:Layer["kind"], value:string, size=24, x=143.5, y=364,
  angle=0, color="#ffffff", font=0):Layer => ({kind,value,size,x,y,angle,color,font});

// Array indices are used by the prompt editor and photo picker. Only the paint
// order changes. New elements and drafts from older editors start at the top.
export type LayerMove = -1 | 1 | "acrossPhotos";
export function layerOrder(layers:Layer[]) {
  const order:(number|"photos")[] = ["photos", ...layers.map((_,i)=>i)];
  const depth = (i:number|"photos") => i==="photos" ? 0 : layers[i].zIndex ?? Number.MAX_SAFE_INTEGER;
  return order.sort((a,b)=>depth(a)-depth(b));
}
export function moveLayer(layers:Layer[], selected:number, move:LayerMove):Layer[] {
  const order=layerOrder(layers);
  const from=order.indexOf(selected);
  if(from<0)return layers;
  const photos=order.indexOf("photos");
  const to=move==="acrossPhotos" ? photos : from+move;
  if(to<0 || to>=order.length)return layers;
  order.splice(from,1);
  order.splice(to,0,selected);
  const center=order.indexOf("photos");
  const result=layers.slice();
  order.forEach((i,position)=>{
    if(i!=="photos")result[i]={...layers[i],zIndex:position-center};
  });
  return result;
}

// Keep each photo and elements beneath the camera layer editable.
export function keepAboveBackground(l:Layer, box?:Box) {
  if(l.kind==="image" || (l.zIndex ?? 1)<0) return true;
  if(!box) return true;
  const c=Math.abs(Math.cos(l.angle*Math.PI/180)), s=Math.abs(Math.sin(l.angle*Math.PI/180));
  const w=(box.w*c+box.h*s)/2, h=(box.h*c+box.w*s)/2;
  return BASIC_FRAME.slots.some(slot => l.x+w>slot.x && l.x-w<slot.x+slot.w && l.y+h>slot.y && l.y-h<slot.y+slot.h);
}
export const initialDesign:Design = {background:colors[0], layers:[]};
const images = new Map<string,Promise<HTMLImageElement>>();
export function load(src:string) {
  const prev = images.get(src);
  if (prev) return prev;
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => { images.delete(src); reject(new Error("이미지를 열 수 없어요. 다른 사진을 골라 주세요.")); };
    image.src = src;
  });
  if (images.size >= 36) images.delete(images.keys().next().value!);
  images.set(src,promise);
  return promise;
}
export function releaseArt() { images.clear(); }
function canvas(width:number, height:number) {
  const result = document.createElement("canvas");
  result.width = width;
  result.height = height;
  return result;
}
export async function normalized(file:Blob, max=1024) {
  if (file.size > 24*1024*1024 || !["image/jpeg","image/png","image/webp"].includes(file.type))
    throw new Error("24MB 이하의 JPG, PNG, WebP 파일을 골라 주세요.");
  const url = URL.createObjectURL(file);
  try {
    const image = await load(url);
    const scale = Math.min(1,max/Math.max(image.naturalHeight,image.naturalWidth));
    const result = canvas(Math.max(1,Math.round(image.naturalWidth*scale)), Math.max(1,Math.round(image.naturalHeight*scale)));
    result.getContext("2d")!.drawImage(image,0,0,result.width,result.height);
    return result.toDataURL();
  } finally { URL.revokeObjectURL(url); images.delete(url); }
}
function png(result:HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => result.toBlob(b => b ? resolve(b) : reject(new Error("이미지를 만들 수 없어요.")), "image/png"));
}
export async function imageBlob(src:string) {
  const image = await load(src);
  const result = canvas(image.naturalWidth,image.naturalHeight);
  result.getContext("2d")!.drawImage(image,0,0);
  return png(result);
}

function font(l:Layer) {
  return (l.font === 0 ? "850 " : "400 ") + l.size + 'px "' + fonts[l.font][0] + '", "Pretendard Variable", sans-serif';
}
export type Box = {w:number;h:number};
export function hit(layer:Layer, box:Box, x:number, y:number, selected=false) {
  // A hidden item cannot intercept taps. Once selected in the list, its
  // outline can still be dragged back out of a camera opening.
  if(!selected && (layer.zIndex ?? 1)<0 && BASIC_FRAME.slots.some(s=>x>=s.x && x<s.x+s.w && y>=s.y && y<s.y+s.h))return false;
  const t = layer.angle*Math.PI/180, dx = x-layer.x, dy = y-layer.y;
  return Math.abs(dx*Math.cos(t)+dy*Math.sin(t)) <= box.w/2+4 && Math.abs(dy*Math.cos(t)-dx*Math.sin(t)) <= box.h/2+4;
}

export async function draw(design:Design, mode:"edit"|"sample"|"export"|"ai", scale=4) {
  const {width,height,slots} = BASIC_FRAME;
  const result = canvas(width*scale,height*scale);
  const ctx = result.getContext("2d")!;
  ctx.scale(scale,scale);
  ctx.fillStyle = design.background;
  ctx.fillRect(0,0,width,height);
  if (design.artwork) ctx.drawImage(await load(design.artwork),0,0,width,height);
  const assets = await Promise.all(design.layers.map(l => l.kind === "text"
    ? document.fonts.load(font(l),l.value || "가").then(()=>null) : load(l.value)));
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const sample = mode === "sample" ? await load("/design-assets/studio-sample.png") : null;
  const paintPhotos = () => slots.forEach(({x,y,w,h},i) => {
    // A clear opening in the exported overlay reveals the actual camera photo.
    ctx.clearRect(x,y,w,h);
    if (mode === "export") return;
    if (sample) {
      const sw=sample.width/2, sh=sample.height/2;
      const ratio=Math.min(sw/w,sh/h)*.96;
      ctx.drawImage(sample, (i%2+.5)*sw-ratio*w/2,(Math.floor(i/2)+.5)*sh-ratio*h/2,w*ratio,h*ratio,x,y,w,h);
    } else {
      ctx.fillStyle= mode==="ai" ? "#101010" : "#eff2f8";
      ctx.fillRect(x,y,w,h);
      if(mode==="edit"){
        ctx.fillStyle="#b3bfd5"; ctx.font='700 21px "Pretendard Variable",sans-serif';
        ctx.fillText(String(i+1),x+w/2,y+h/2);
      }
    }
  });
  const boxes:Box[]=[];
  for(const i of layerOrder(design.layers)){
    if(i==="photos"){ paintPhotos(); continue; }
    const l=design.layers[i];
    const image = assets[i];
    ctx.save();
    ctx.translate(l.x,l.y);
    ctx.rotate(l.angle*Math.PI/180);
    if(l.flip) ctx.scale(-1,1);
    let w=l.size, h=l.size;
    if (image) {
      h=w*image.naturalHeight/image.naturalWidth;
      ctx.drawImage(image,-w/2,-h/2,w,h);
    } else {
      ctx.font=font(l);
      ctx.fillStyle=l.color;
      w=Math.max(8,ctx.measureText(l.value).width);
      ctx.fillText(l.value,0,0);
    }
    ctx.restore();
    boxes[i]={w,h};
  }
  return {result,boxes};
}

export async function exportPNG(design:Design, forAI=false) {
  return png((await draw(design,forAI ? "ai" : "export")).result);
}
