/** Photo openings measured in a 1024 × 1536 frame coordinate space. */
export const POCHEON_FRAMES = [
  { id: "pocheon_1", name: "포천네것 · 마스코트", src: "pocheon/frame-1.png", example: "pocheon/frame-1-example.png", width: 1024, height: 1536,
    slots: [{ x: 66, y: 192, w: 425, h: 472, r: 20 }, { x: 535, y: 192, w: 425, h: 472, r: 20 }, { x: 66, y: 708, w: 425, h: 472, r: 20 }, { x: 535, y: 708, w: 425, h: 472, r: 20 }] },
  { id: "pocheon_2", name: "포천네것 · 자연", src: "pocheon/frame-2.png", example: "pocheon/frame-2-example.png", width: 1024, height: 1536,
    slots: [{ x: 78, y: 268, w: 417, h: 480, r: 24 }, { x: 530, y: 268, w: 417, h: 480, r: 24 }, { x: 78, y: 785, w: 417, h: 476, r: 24 }, { x: 530, y: 785, w: 417, h: 476, r: 24 }] },
] as const;

const prSlots = [
  { x: 18, y: 22, w: 239, h: 258, r: 0 }, { x: 278, y: 22, w: 237, h: 258, r: 0 },
  { x: 18, y: 299, w: 239, h: 258, r: 0 }, { x: 278, y: 299, w: 237, h: 258, r: 0 },
] as const;

export const PR_FRAMES = [
  { id: "pr_white", name: "화이트", src: "pr/white.png", width: 534, height: 801, slots: prSlots },
  { id: "pr_black", name: "블랙", src: "pr/black.png", width: 534, height: 801, slots: prSlots },
] as const;

const portraitFrames = [...POCHEON_FRAMES, ...PR_FRAMES];
export const isPocheonFrame = (id: string) => portraitFrames.some(frame => frame.id === id);

export function getPocheonFrame(id: string) {
  const frame = portraitFrames.find(frame => frame.id === id);
  if (!frame) throw new Error(`Unknown Pocheon frame: ${id}`);
  return frame;
}

/** Match the camera viewport and stored photo to the frame's first opening. */
export function getPocheonCaptureCrop(id: string, sourceWidth: number, sourceHeight: number) {
  if (sourceWidth <= 0 || sourceHeight <= 0) throw new Error("VIDEO_NOT_READY");
  const slot = getPocheonFrame(id).slots[0];
  const aspect = slot.w / slot.h;
  const width = Math.min(sourceWidth, sourceHeight * aspect);
  const height = width / aspect;
  return {
    x: (sourceWidth - width) / 2, y: (sourceHeight - height) / 2,
    width, height, outputWidth: Math.round(width), outputHeight: Math.round(height),
  };
}
