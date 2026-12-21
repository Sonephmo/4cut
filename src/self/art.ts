import { BASIC_FRAME } from "../lib/composeCanvas";

export const fonts = [
  ["Pretendard Variable","프리텐다드"], ["Gowun Dodum","고운돋움"],
  ["Animal Crossing Logo","화양연화"], ["Eulyoo1945","을유1945"],
] as const;
export const colors = ["#1d4dfa","#ffffff","#181923","#ffc6da","#fe5465","#ffe371","#a5e6cd","#90d5ff","#bcabff"];
export const stickers = ["/design-assets/mascots/haesol.png",
  ...["image 108","image 109","image 110","image 111","image 113","AI_1","경영1","약학1","디보1","상심2","세유1"].map(file => "/design-assets/haesol/" + file + ".svg")];
export const patterns = ["단색","모눈","도트","체크"];
export type Layer = {
  kind:"text"|"image"|"sticker"; value:string; x:number; y:number; size:number; angle:number;
  font:number; color:string;
};
export type Design = { background:string; pattern:number; layers:Layer[]; artwork?:string };
export const layer = (kind:Layer["kind"], value:string, size=24, x=143.5, y=364,
  angle=0, color="#ffffff", font=0):Layer => ({kind,value,size,x,y,angle,color,font});

export const presets:{name:string; design:Design}[] = [
  {name:"해솔 블루", design:{background:colors[0],pattern:1,layers:[
    layer("text","HAESOL CLUB",10,96,334,0,"#ffed70"),
    layer("text","우리의 하루",28,96,362,-4),
    layer("text","✦    ✦    ✦",13,96,392,0,"#ffed70"),
    layer("sticker",stickers[0],87,226,369,9),
    layer("text","✦",23,181,328,-12,colors[5]),
    layer("text","♥",18,26,398,-10,colors[3]),
  ]}},
  {name:"러브 레터",design:{background:"#ffcada",pattern:2,layers:[
    layer("text","with love",42,144,359,-6,"#be1648",3),
    layer("text","♥  오늘도 함께  ♥",13,145,399,0,"#be1648",1),
    layer("text","♥",31,42,337,-15,"#ffffff"),layer("text","♥",24,250,369,12,"#ffffff"),
  ]}},
  {name:"미드나잇",design:{background:"#161720",pattern:0,layers:[
    layer("text","✦  ✧  ✦",17,144,327,0,"#d2c4ff"),
    layer("text","MIDNIGHT",39,143,363), layer("text","우리만의 작은 우주",13,143,400,0,"#d2c4ff",3),
  ]}},
  {name:"버터 데이",design:{background:"#ffdf76",pattern:3,layers:[
    layer("text","Happy Day!",39,143,357,-5,"#133775",2),
    layer("text","✿   오늘의 네 컷   ✿",14,143,396,0,"#133775"),
  ]}},
  {name:"빈 프레임",design:{background:"#ffffff",pattern:0,layers:[]}}
];
export function inSlot(x:number, y:number) {
  return BASIC_FRAME.slots.some(s => x>=s.x && x<s.x+s.w && y>=s.y && y<s.y+s.h);
}
export const initialDesign = presets[0].design;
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
export function hit(layer:Layer, box:Box, x:number, y:number) {
  const t = layer.angle*Math.PI/180, dx = x-layer.x, dy = y-layer.y;
  return Math.abs(dx*Math.cos(t)+dy*Math.sin(t)) <= box.w/2+4 && Math.abs(dy*Math.cos(t)-dx*Math.sin(t)) <= box.h/2+4;
}

export async function draw(design:Design, mode:"edit"|"sample"|"export"|"ai", selected=-1, scale=4) {
  const {width,height,slots} = BASIC_FRAME;
  const result = canvas(width*scale,height*scale);
  const ctx = result.getContext("2d")!;
  ctx.scale(scale,scale);
  ctx.fillStyle = design.background;
  ctx.fillRect(0,0,width,height);
  ctx.fillStyle = design.background === "#ffffff" ? "#19386b20" : "#ffffff32";
  if (design.pattern) {
    for(let x=0; x<width; x+=14) for(let y=0; y<height; y+=14) {
      if (design.pattern === 1) {ctx.fillRect(x,y,14,.55);ctx.fillRect(x,y,.55,14);}
      if (design.pattern === 2) {ctx.beginPath();ctx.arc(x+7,y+7,1.6,0,Math.PI*2);ctx.fill();}
      if (design.pattern === 3 && ((x+y)/14)%2 === 0) ctx.fillRect(x,y,14,14);
    }
  }
  if (design.artwork) ctx.drawImage(await load(design.artwork),0,0,width,height);
  const assets = await Promise.all(design.layers.map(l => l.kind === "text"
    ? document.fonts.load(font(l),l.value || "가").then(()=>null) : load(l.value)));
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const boxes = design.layers.map((l,i) => {
    const image = assets[i];
    ctx.save();
    ctx.translate(l.x,l.y);
    ctx.rotate(l.angle*Math.PI/180);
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
    return {w,h};
  });
  const sample = mode === "sample" ? await load("/design-assets/studio-sample.png") : null;
  slots.forEach(({x,y,w,h},i) => {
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
  const active=design.layers[selected];
  if(active && mode==="edit") {
    const {w,h}=boxes[selected];
    ctx.save();ctx.translate(active.x,active.y);ctx.rotate(active.angle*Math.PI/180);
    ctx.strokeStyle="#14224a";ctx.lineWidth=1.6;ctx.strokeRect(-w/2-4,-h/2-4,w+8,h+8);
    ctx.strokeStyle="#ffffff";ctx.lineWidth=1;ctx.strokeRect(-w/2-4,-h/2-4,w+8,h+8);
    for(const x of [-w/2-4,w/2+4]) for(const y of [-h/2-4,h/2+4]){
      ctx.beginPath();ctx.arc(x,y,2.8,0,Math.PI*2);ctx.fillStyle="#fff";ctx.fill();
      ctx.strokeStyle="#1d4dfa";ctx.stroke();
    }
    ctx.restore();
  }
  return {result,boxes};
}

export async function exportPNG(design:Design, forAI=false) {
  return png((await draw(design,forAI ? "ai" : "export")).result);
}
