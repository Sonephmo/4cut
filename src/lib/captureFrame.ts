/** Mirror the full camera image. Each print layout crops its own photo slots. */
export function captureCameraFrame(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  maximumEdge = Infinity,
) {
  if (sourceWidth <= 0 || sourceHeight <= 0) throw new Error("VIDEO_NOT_READY");
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, maximumEdge / Math.max(sourceWidth, sourceHeight));
  canvas.width = Math.max(1, Math.round(sourceWidth * scale));
  canvas.height = Math.max(1, Math.round(sourceHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("CANVAS_CONTEXT_FAIL");
  context.translate(canvas.width, 0);
  context.scale(-1, 1);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}
