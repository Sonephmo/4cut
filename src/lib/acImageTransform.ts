/** Local kiosk and the older print-server booth. */

import { hasWebAiKey, transformWithFal, uploadImageForFal } from "./falClient";
import { isLocalKiosk, isPublicBooth, transformLocalImage } from "./localKiosk";
import { boothPrompts } from "../../local-kiosk/booth-prompts.mjs";
import type { ChiikawaStyle } from "../shared/types";

/** Legacy booth with a key supplied by its operator. */
async function uploadBlobForFal(blobUrl: string): Promise<string> {
  const blob = await fetch(blobUrl).then((r) => r.blob());
  return uploadImageForFal(blob);
}

/**
 * @param previewUrl 선택된 썸네일 (blob: 또는 https)
 * @returns 변환 결과 이미지 URL
 */
export async function transformAnimalCrossingImage(previewUrl: string, style: "ac" | "chiikawa" = "ac", chiikawaStyle: ChiikawaStyle = "human", sessionUuid?: string): Promise<string> {
  if (isPublicBooth) throw new Error("웹 촬영에서는 서버를 통해서만 AI 변환을 요청할 수 있어요.");
  const preset = style === "chiikawa" ? chiikawaStyle : "forest";
  const prompt = boothPrompts[preset];
  if (isLocalKiosk) {
    if (!sessionUuid) throw new Error("LOCAL_SESSION_REQUIRED");
    const response = await fetch(previewUrl);
    if (!response.ok) throw new Error("AI_INPUT_LOAD_FAILED");
    return transformLocalImage(sessionUuid, await response.blob(), prompt, style);
  }
  if (!hasWebAiKey()) {
    throw new Error("AI 변환 키가 설정되지 않았어요. 운영자에게 문의해 주세요.");
  }

  const publicUrl = previewUrl.startsWith("blob:")
    ? await uploadBlobForFal(previewUrl)
    : previewUrl;

  const result = await transformWithFal({
    imageUrl: publicUrl,
    prompt,
  });

  return result.imageUrl;
}
