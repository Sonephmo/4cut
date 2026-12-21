import type { SelfieSegmentation } from "@mediapipe/selfie_segmentation";
import { posterize } from "./poster";

class CutoutError extends Error {}

const timeoutMessage = "배경 제거 시간이 길어졌어요. 잠시 후 다시 시도해 주세요.";
const plainMessage = "가장자리가 단색이고 배경과 대상의 색이 다른 사진을 골라 주세요.";
const personMessage = "인물을 찾지 못했어요. 사람이 선명하게 나온 사진을 골라 주세요.";

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: number | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new CutoutError(timeoutMessage)), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    window.clearTimeout(timer);
  }
}

function surface(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new CutoutError("사진을 열 수 없어요. 더 작은 사진으로 시도해 주세요.");
  return ctx;
}

// The browser bundle and all model dependencies are served by the same device.
let model: SelfieSegmentation | undefined;
let personQueue = Promise.resolve();

async function loadModel() {
  // Check before the legacy runtime opens its own blocking WebGL error dialog.
  const probe = document.createElement("canvas");
  const gl = probe.getContext("webgl2") ?? probe.getContext("webgl");
  if (!gl) throw new CutoutError("이 기기에서는 인물을 인식할 수 없어요. 단색 배경을 선택해 주세요.");
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  const scope = window as Window & { SelfieSegmentation?: typeof SelfieSegmentation };
  if (!scope.SelfieSegmentation) {
    const script = document.createElement("script");
    script.src = "/segment/selfie_segmentation.js";
    try {
      await withTimeout(new Promise<void>((resolve, reject) => {
        script.onload = () => resolve();
        script.onerror = () => reject(new CutoutError("인물 인식 도구를 불러오지 못했어요."));
        document.head.appendChild(script);
      }), 12000);
    } finally {
      script.remove();
    }
  }
  if (!scope.SelfieSegmentation) throw new CutoutError("인물 인식 도구를 시작할 수 없어요.");
  const segmenter = new scope.SelfieSegmentation({ locateFile: name => "/segment/" + name });
  segmenter.setOptions({ selfieMode: false, modelSelection: 0 });
  return segmenter;
}

async function personMask(image: HTMLImageElement) {
  // Limit the tensor input, never the original image used for the export.
  const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = surface(width, height);
  ctx.drawImage(image, 0, 0, width, height);

  let received = false;
  try {
    if (model) model.reset();
    else model = await loadModel();
    model.onResults(({ segmentationMask }) => {
      if (!segmentationMask) return;
      // The mask can be a transient GPU buffer. Copy it before returning.
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(segmentationMask, 0, 0, width, height);
      received = true;
    });
    await withTimeout(model.send({ image: ctx.canvas }), 25000);
    model.onResults(() => {});
  } catch (error) {
    const failed = model;
    model = undefined;
    if (failed) {
      failed.onResults(() => {});
      void failed.close().catch(() => {});
    }
    if (error instanceof CutoutError) throw error;
    throw new CutoutError("인물 인식에 실패했어요. 다시 시도하거나 단색 배경을 선택해 주세요.");
  }
  if (!received) throw new CutoutError(personMessage);

  const mask = ctx.getImageData(0, 0, width, height);
  let foreground = 0;
  for (let i = 3; i < mask.data.length; i += 4) {
    const alpha = mask.data[i];
    if (alpha >= 128) foreground++;
    // Suppress stray low-confidence pixels but leave a soft hairline.
    mask.data[i] = (alpha - 24) * 255 / 208;
  }
  if (foreground < width * height * .001) throw new CutoutError(personMessage);
  if (foreground === width * height) throw new CutoutError("배경이 조금 더 보이는 사진을 골라 주세요.");
  ctx.putImageData(mask, 0, 0);
  return ctx.canvas;
}

async function clearPlainBackground(ctx: CanvasRenderingContext2D) {
  const { width, height } = ctx.canvas;
  const pixels = ctx.getImageData(0, 0, width, height);
  const { data } = pixels;
  const edges: number[] = [];
  for (let x = 0; x < width; x++) edges.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y++) edges.push(y * width, (y + 1) * width - 1);

  // Use the most frequent edge color so a subject touching one edge survives.
  const colors = new Map<number, { count: number; r: number; g: number; b: number }>();
  let dominant = { count: 0, r: 0, g: 0, b: 0 };
  for (const p of edges) {
    const i = p * 4;
    if (data[i + 3] < 128) continue;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const key = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4);
    const bin = colors.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
    bin.count++;
    bin.r += r;
    bin.g += g;
    bin.b += b;
    colors.set(key, bin);
    if (bin.count > dominant.count) dominant = bin;
  }
  if (dominant.count < edges.length * .1) throw new CutoutError(plainMessage);
  const red = dominant.r / dominant.count;
  const green = dominant.g / dominant.count;
  const blue = dominant.b / dominant.count;
  const queue = new Uint32Array(width * height);
  let tail = 0;

  function visit(p: number) {
    const i = 4 * p;
    if (!data[i + 3]) return;
    const distance = (data[i] - red) ** 2 + (data[i + 1] - green) ** 2 + (data[i + 2] - blue) ** 2;
    if (distance > 42 ** 2) {
      // Feather the transition at the subject boundary.
      if (distance < 68 ** 2) {
        data[i + 3] = Math.min(data[i + 3], (Math.sqrt(distance) - 42) * 255 / 26);
      }
      return;
    }
    data[i + 3] = 0;
    queue[tail++] = p;
  }

  const start = performance.now();
  edges.forEach(visit);
  for (let head = 0; head < tail; head++) {
    const p = queue[head];
    if (p % width) visit(p - 1);
    if (p % width < width - 1) visit(p + 1);
    if (p >= width) visit(p - width);
    if (p + width < queue.length) visit(p + width);
    if (head && head % 262144 === 0) {
      if (performance.now() - start > 12000) throw new CutoutError(timeoutMessage);
      await new Promise(resolve => window.setTimeout(resolve, 0));
    }
  }
  if (!tail || !data.some((value, i) => i % 4 === 3 && value > 32)) throw new CutoutError(plainMessage);
  ctx.putImageData(pixels, 0, 0);
}

export type PhotoEffect = "plain" | "person" | "mono" | "blur" | "sticker" | "poster";

function stylePerson(ctx:CanvasRenderingContext2D, image:HTMLImageElement, mode:PhotoEffect) {
  const { width, height } = ctx.canvas;
  const radius = Math.max(1, Math.round(Math.min(width, height) * .018));
  if (mode === "sticker") {
    const outline = surface(width, height);
    for (let i = 0; i < 32; i++) {
      const angle = Math.PI * i / 16;
      outline.drawImage(ctx.canvas, Math.cos(angle)*radius, Math.sin(angle)*radius);
    }
    outline.globalCompositeOperation = "source-in";
    outline.fillStyle = "#fff";
    outline.fillRect(0, 0, width, height);
    ctx.drawImage(outline.canvas, 0, 0);
  } else if (mode === "mono" || mode === "blur") {
    if (!("filter" in ctx)) throw new CutoutError("이 효과는 최신 Chrome에서 사용할 수 있어요.");
    // Extend the blurred background under the edges to avoid translucent borders.
    const pad = mode === "blur" ? radius*3 : 0;
    ctx.filter = mode === "blur" ? "blur("+radius+"px)" : "grayscale(1)";
    ctx.drawImage(image, -pad, -pad, width+pad*2, height+pad*2);
  }
}

/** Render at source resolution without sending the image off the device. */
export async function editPhoto(image: HTMLImageElement, mode: PhotoEffect): Promise<string> {
  try {
    if (!image.complete) await withTimeout(image.decode(), 12000);
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height) throw new CutoutError("사진을 불러올 수 없어요. 다른 사진을 골라 주세요.");
    const ctx = surface(width, height);
    ctx.drawImage(image, 0, 0);
    if (mode === "poster") {
      const pixels = ctx.getImageData(0, 0, width, height);
      posterize(pixels.data);
      ctx.putImageData(pixels, 0, 0);
    } else if (mode === "plain") {
      await clearPlainBackground(ctx);
    } else {
      // A MediaPipe instance has a single results listener.
      const task = personQueue.then(() => personMask(image));
      personQueue = task.then(() => {}, () => {});
      const mask = await task;
      ctx.globalCompositeOperation = "destination-in";
      ctx.drawImage(mask, 0, 0, width, height);
      ctx.globalCompositeOperation = "destination-over";
      stylePerson(ctx, image, mode);
    }
    const png = ctx.canvas.toDataURL("image/png");
    if (!png.startsWith("data:image/png;base64,")) throw new CutoutError("사진이 너무 커요. 더 작은 사진을 골라 주세요.");
    return png;
  } catch (error) {
    if (error instanceof CutoutError) throw error;
    throw new CutoutError("사진을 처리할 수 없어요. 다른 사진으로 시도해 주세요.");
  }
}
