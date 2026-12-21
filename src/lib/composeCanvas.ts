import { asset } from "../design/asset";
import type { StickerPlacement } from "../shared/types";
import { AC_FRAME } from "../shared/animalCrossingFrame";
import { CHIIKAWA_FRAME } from "../shared/chiikawaFrame";

// Preview and print share these logical coordinates. Print at 4× resolution.
const PRINT_SCALE = 4;
export const BASIC_FRAME = {
  width: 287,
  height: 432,
  slots: [
    { x:  10, y:   9, w: 129, h: 140 },
    { x: 148, y:   9, w: 129, h: 140 },
    { x:  10, y: 158, w: 129, h: 139 },
    { x: 148, y: 158, w: 129, h: 139 },
  ],
  quote: { x: 33, y: 348, w: 220, h: 29, fontSize: 13 },
  brand: { x: 88, y: 371, w: 111, h: 22, fontSize: 17 },
  brandText: "2026 해솔네컷",
} as const;

export const BIO_FRAME = {
  width: 626,
  height: 908,
  slots: [
    { x:  62, y:  55, w: 251, h: 353 },
    { x: 313, y:  55, w: 251, h: 353 },
    { x:  62, y: 419, w: 251, h: 353 },
    { x: 313, y: 419, w: 251, h: 353 },
  ],
} as const;

export function bioFrameSrc(frameId: string): string {
  return asset(frameId === "bh_bio_pink"
    ? "bh_bio_frame/Frame_pink.png"
    : "bh_bio_frame/네컷프레임2_블랙_수정2 1.png");
}

type FrameConfig = { bgColor: string; textColor: string; quote?: string };

const quote = '"CHAllenge,  CHAnce,  CHAnge"';
export const FRAME_DATA: Record<string, FrameConfig> = {
  basic_001: { bgColor: "#ffce4c", textColor: "#000" },
  basic_black: { bgColor: "#2b2b2b", textColor: "#fff" },
  basic_white: { bgColor: "#f5f0e8", textColor: "#372a15" },

  designed_default: { bgColor: "#5c5c5c", textColor: "#fff", quote },

  // 14종 커스텀 컬러 (DESIGN 화면용)
  color_FFFFFF: { bgColor: "#FFFFFF", textColor: "#000", quote },
  color_F3EBD5: { bgColor: "#F3EBD5", textColor: "#000", quote },
  color_FF8C8F: { bgColor: "#FF8C8F", textColor: "#fff", quote },
  color_C8FD9A: { bgColor: "#C8FD9A", textColor: "#000", quote },
  color_EAAAFF: { bgColor: "#EAAAFF", textColor: "#fff", quote },
  color_FFFF94: { bgColor: "#FFFF94", textColor: "#000", quote },
  color_83BEFE: { bgColor: "#83BEFE", textColor: "#fff", quote },
  color_000000: { bgColor: "#000000", textColor: "#fff", quote },
  color_5C5C5C: { bgColor: "#5C5C5C", textColor: "#fff", quote },
  color_C10000: { bgColor: "#C10000", textColor: "#fff", quote },
  color_63CA7D: { bgColor: "#63CA7D", textColor: "#fff", quote },
  color_9F8EFF: { bgColor: "#9F8EFF", textColor: "#fff", quote },
  color_FFCF8B: { bgColor: "#FFCF8B", textColor: "#fff", quote },
  color_5656FF: { bgColor: "#5656FF", textColor: "#fff", quote },
};

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`IMAGE_LOAD_FAIL: ${src}`));
    img.src = src;
  });
}

function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("BLOB_FAIL")), "image/png");
  });
}

/** object-fit: cover */
function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
) {
  const ir = img.naturalWidth / img.naturalHeight;
  const wr = dw / dh;
  let sx: number;
  let sy: number;
  let sw: number;
  let sh: number;
  if (ir > wr) {
    sh = img.naturalHeight;
    sw = sh * wr;
    sx = (img.naturalWidth - sw) / 2;
    sy = 0;
  } else {
    sw = img.naturalWidth;
    sh = sw / wr;
    sx = 0;
    sy = (img.naturalHeight - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function drawFourPhotos(
  frame: typeof BASIC_FRAME | typeof BIO_FRAME,
  photos: HTMLImageElement[],
  background?: string,
) {
  const canvas = document.createElement("canvas");
  canvas.width = frame.width * PRINT_SCALE;
  canvas.height = frame.height * PRINT_SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("CANVAS_CONTEXT_FAIL");
  ctx.scale(PRINT_SCALE, PRINT_SCALE);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, frame.width, frame.height);
  }
  frame.slots.forEach(({ x, y, w, h }, index) => {
    drawImageCover(ctx, photos[index], x, y, w, h);
  });
  return ctx;
}

function drawFooter(ctx: CanvasRenderingContext2D, frame: FrameConfig) {
  const { quote, brand, brandText } = BASIC_FRAME;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = frame.textColor;
  if (frame.quote) {
    ctx.font = `400 ${quote.fontSize}px "Gowun Dodum", "Malgun Gothic", sans-serif`;
    ctx.fillText(frame.quote, quote.x + quote.w / 2, quote.y + quote.h / 2);
  }
  ctx.font = `400 ${brand.fontSize}px "Eulyoo1945", "Malgun Gothic", "Apple SD Gothic Neo", serif`;
  ctx.fillText(brandText, brand.x + brand.w / 2, brand.y + brand.h / 2);
}

/** Print a basic or custom Haesol frame with its selected stickers. */
export async function composeFinalImageBlob(
  imageUrls: string[],
  frameId: string,
  stickerPlacements: StickerPlacement[] = [],
): Promise<Blob> {
  if (imageUrls.length !== 4) throw new Error("SELECTED_PATHS_MUST_BE_4");
  const frame = FRAME_DATA[frameId] ?? FRAME_DATA.designed_default;
  const [photos, stickers] = await Promise.all([
    Promise.all(imageUrls.map(loadImage)),
    Promise.all(stickerPlacements.map(sticker => loadImage(asset(sticker.src)))),
    document.fonts.load('17px "Eulyoo1945"'),
    frame.quote && document.fonts.load('13px "Gowun Dodum"'),
  ]);
  const ctx = drawFourPhotos(BASIC_FRAME, photos, frame.bgColor);
  drawFooter(ctx, frame);

  // Match the preview's object-fit: contain, including non-square stickers.
  stickerPlacements.forEach(({ x, y, w, h }, index) => {
    const img = stickers[index];
    const scale = Math.min(w / img.naturalWidth, h / img.naturalHeight);
    const width = img.naturalWidth * scale;
    const height = img.naturalHeight * scale;
    ctx.drawImage(img, x + (w - width) / 2, y + (h - height) / 2, width, height);
  });
  return toPng(ctx.canvas);
}

/** Validate at selection time and again when the final sheet is composed. */
export async function loadSelfFrame(selfFrameUrl: string | null): Promise<HTMLImageElement> {
  if (!selfFrameUrl || !/^(blob:|data:image\/png[;,])/i.test(selfFrameUrl)) {
    throw new Error("SELF_FRAME_INVALID");
  }
  const overlay = await loadImage(selfFrameUrl).catch(() => { throw new Error("SELF_FRAME_INVALID"); });
  if (overlay.naturalWidth !== BASIC_FRAME.width * PRINT_SCALE ||
      overlay.naturalHeight !== BASIC_FRAME.height * PRINT_SCALE) {
    throw new Error("SELF_FRAME_INVALID");
  }
  return overlay;
}

/** The imported PNG owns the entire design, including the footer. */
export async function composeSelfPrint(imageUrls: string[], selfFrameUrl: string | null): Promise<Blob> {
  if (imageUrls.length !== BASIC_FRAME.slots.length) throw new Error("SELECTED_PATHS_MUST_BE_4");
  const [overlay, ...photos] = await Promise.all([loadSelfFrame(selfFrameUrl), ...imageUrls.map(loadImage)]);
  const ctx = drawFourPhotos(BASIC_FRAME, photos, "#fff");
  ctx.drawImage(overlay, 0, 0, BASIC_FRAME.width, BASIC_FRAME.height);
  return toPng(ctx.canvas);
}

export async function composeBioPrint(
  imageUrls: string[],
  frameId: "bh_bio_black" | "bh_bio_pink",
): Promise<Blob> {
  if (imageUrls.length !== 4) throw new Error("SELECTED_PATHS_MUST_BE_4");
  const [overlay, ...photos] = await Promise.all([
    loadImage(bioFrameSrc(frameId)),
    ...imageUrls.map(loadImage),
  ]);
  const ctx = drawFourPhotos(BIO_FRAME, photos);
  ctx.drawImage(overlay, 0, 0, BIO_FRAME.width, BIO_FRAME.height);
  return toPng(ctx.canvas);
}

export async function composeChiikawaPrint(imageUrl: string): Promise<Blob> {
  const frame = CHIIKAWA_FRAME;
  const [photo, ...decorations] = await Promise.all([
    loadImage(imageUrl),
    ...frame.decorations.map((item) => loadImage(asset(item.src))),
  ]);
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 1800;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("CANVAS_CONTEXT_FAIL");
  ctx.scale(1200 / frame.width, 1800 / frame.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = frame.background;
  ctx.fillRect(0, 0, frame.width, frame.height);
  const p = frame.photo;
  drawImageCover(ctx, photo, p.x, p.y, p.w, p.h);
  frame.decorations.forEach((item, i) => ctx.drawImage(decorations[i], item.x, item.y, item.w, item.h));
  return toPng(canvas);
}

/** Compose the shared 4×6 layout at 300 dpi (1200×1800). */
export async function composeAnimalCrossingPrint(imageUrl: string): Promise<Blob> {
  const scale = 1200 / AC_FRAME.width;
  const [main, logo] = await Promise.all([
    loadImage(imageUrl),
    loadImage(asset(AC_FRAME.logoSrc)),
    document.fonts.load('64px "' + AC_FRAME.font + '"', "모여봐요차대의숲").then((fonts) => {
      if (!fonts.length) throw new Error("AC_LOGO_FONT_LOAD_FAIL");
    }),
  ]);
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 1800;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("CANVAS_CONTEXT_FAIL");
  ctx.scale(scale, scale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = AC_FRAME.background;
  ctx.fillRect(0, 0, AC_FRAME.width, AC_FRAME.height);
  const p = AC_FRAME.photo;
  drawImageCover(ctx, main, p.x, p.y, p.w, p.h);
  const l = AC_FRAME.logo;
  ctx.drawImage(logo, l.x, l.y, l.w, l.h);

  // Render lettering at print resolution instead of enlarging a small raster logo.
  ctx.fillStyle = AC_FRAME.textColor;
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0, 0, 0, 0.25)";
  ctx.shadowOffsetY = 4 * scale;
  ctx.shadowBlur = 4 * scale;
  for (const label of AC_FRAME.labels) {
    ctx.font = label.size + 'px "' + AC_FRAME.font + '"';
    const chars = Array.from(label.text);
    const spacing = label.size * label.spacing;
    // Center visible lettering without a trailing letter-spacing advance.
    const width = chars.reduce((sum, char) => sum + ctx.measureText(char).width, 0) + spacing * (chars.length - 1);
    let x = label.x + (label.w - width) / 2;
    for (const char of chars) {
      ctx.fillText(char, x, label.y + label.h / 2);
      x += ctx.measureText(char).width + spacing;
    }
  }
  return toPng(canvas);
}
