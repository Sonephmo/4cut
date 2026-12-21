import { stickers } from "./art";
import { referenceLimit } from "./prompt";

export const selfMaxBytes = 4_350_000;
const referenceEdge = 768;
const minEdge = 96;

async function stickerFile(path:string) {
  const response = await fetch(path, {mode:"same-origin", redirect:"error", signal:AbortSignal.timeout(15000)});
  if (!response.ok) throw new Error();
  if (!path.endsWith(".svg")) return response.blob();

  // The stickers have tiny display sizes. Use the viewBox even when the SVG
  // has no intrinsic size, so its embedded drawing is rasterized at full size.
  const doc = new DOMParser().parseFromString(await response.text(), "image/svg+xml");
  const svg = doc.querySelector("svg");
  if (!svg) throw new Error();
  const {width,height} = svg.viewBox.baseVal;
  if (!width || !height) throw new Error();
  const scale = referenceEdge / Math.max(width,height);
  svg.setAttribute("width", String(Math.round(width*scale)));
  svg.setAttribute("height", String(Math.round(height*scale)));
  return new Blob([new XMLSerializer().serializeToString(svg)], {type:"image/svg+xml"});
}

async function decode(src:string | Blob) {
  const image = new Image();
  const url = typeof src === "string" ? src : URL.createObjectURL(src);
  try {
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error();
    return image;
  } finally {
    if (typeof src !== "string") URL.revokeObjectURL(url);
  }
}

function render(image:HTMLImageElement, edge:number) {
  const scale = Math.min(1, edge / Math.max(image.naturalWidth,image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1,Math.round(image.naturalWidth*scale));
  canvas.height = Math.max(1,Math.round(image.naturalHeight*scale));
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  return new Promise<Blob>((resolve,reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error()), "image/png");
  });
}

// Re-sample from the originals. Estimate the next edge from the measured
// encoded size, leaving a little room for PNG compression variability.
async function fit(images:HTMLImageElement[], budget:number, maxEdge=Infinity) {
  const largest = Math.max(...images.flatMap(image => [image.naturalWidth,image.naturalHeight]));
  let edge = Math.min(largest,maxEdge);
  while (true) {
    const parts = await Promise.all(images.map(image => render(image,edge)));
    const size = parts.reduce((sum,part) => sum + part.size,0);
    if (size <= budget || edge <= minEdge) return {parts,size};
    edge = Math.max(minEdge, Math.floor(edge * .95 * Math.sqrt(Math.max(0,budget) / size)));
  }
}

export async function referencePayload(kind:"image"|"frame", source:Blob, references:string[]) {
  if (references.length > referenceLimit) throw new Error("참고 이미지는 한 번에 5장까지 넣을 수 있어요.");
  if (references.some(src => !src.startsWith("data:image/png;base64,") && !stickers.includes(src)))
    throw new Error("참고 이미지로 업로드한 사진이나 해솔 스티커를 골라 주세요.");

  const budget = selfMaxBytes - 4*(references.length+1);
  const tooLarge = "이미지 용량이 너무 커요. 참고 이미지를 줄이거나 더 작은 사진을 골라 주세요.";
  if (kind === "frame" && source.size >= budget) throw new Error(tooLarge);
  let refs;
  try {
    const images = await Promise.all(references.map(async src =>
      decode(src.startsWith("data:") ? src : await stickerFile(src))));
    refs = await fit(images, budget - source.size, referenceEdge);
    // Keep the print sheet pixel-exact. Only shrink a photo as a last resort.
    if (kind === "image" && source.size + refs.size > budget) {
      const photo = await decode(source);
      source = (await fit([photo], budget - refs.size)).parts[0];
    }
  } catch {
    throw new Error("참고 이미지를 준비하지 못했어요. 다른 이미지로 다시 시도해 주세요.");
  }
  if (source.size + refs.size > budget) throw new Error(tooLarge);

  const body:BlobPart[] = [];
  for (const png of [source,...refs.parts]) {
    const length = new ArrayBuffer(4);
    new DataView(length).setUint32(0, png.size, false);
    body.push(length,png);
  }
  return new Blob(body, {type:"application/octet-stream"});
}
