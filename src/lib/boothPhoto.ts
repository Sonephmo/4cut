import type { ChiikawaStyle } from "../shared/types";

// The server supplies the preset prompt and FAL credentials. Never send a
// gallery, session ID or unselected photo, and never auto-retry a paid POST.
export async function transformBoothPhoto(preview: string, style: "forest" | ChiikawaStyle): Promise<Blob> {
  if (!preview.startsWith("blob:")) throw new Error("촬영한 사진을 다시 선택해 주세요.");
  const source = await fetch(preview);
  const image = await source.blob();
  if (!source.ok || image.type !== "image/png" || !image.size || image.size > 4_350_000)
    throw new Error("촬영한 사진을 읽을 수 없어요. 다시 촬영해 주세요.");

  const url = new URL("/api/self", import.meta.env.VITE_SELF_STUDIO_URL);
  url.searchParams.set("action", "booth");
  url.searchParams.set("style", style);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST", body: image, credentials: "omit", redirect: "error",
      headers: { "Content-Type": "image/png", "X-Self-Request": "1" },
      signal: AbortSignal.timeout(125000),
    });
  } catch {
    throw new Error("AI 서버에 연결하지 못했어요. 사진은 그대로 있어요. 연결을 확인해 주세요.");
  }
  if (!response.ok) {
    const error = (await response.json().catch(() => null))?.error;
    throw new Error(typeof error === "string" ? error : "사진을 변환하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
  const result = await response.blob();
  if (result.type !== "image/png" || !result.size) throw new Error("AI 사진을 불러오지 못했어요.");
  return result;
}
