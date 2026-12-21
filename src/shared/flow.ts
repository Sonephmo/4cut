import type { AppStep } from "./types";
import { CHIIKAWA_FRAME_ID } from "./chiikawaFrame";

export const FOREST_ID = "ac_동숲";
export const HAESOL_ID = "designed_001";
export const SELF_FRAME_ID = "self_frame";

export const STANDARD_MODES = [
  { id: HAESOL_ID, theme: "haesol", title: "해솔 프레임", description: "해솔이 스티커로 꾸미는 네 컷" },
  { id: "basic_001", theme: "basic", title: "기본 프레임", description: "깔끔한 블랙과 화이트" },
  { id: "bh_bio", theme: "bio", title: "차병헌 ♥ 비오", description: "두 마스코트와 함께" },
  { id: FOREST_ID, theme: "forest", title: "차대의숲", description: "숲속 마을의 주인공으로" },
  { id: CHIIKAWA_FRAME_ID, theme: "chiikawa", title: "차의카와", description: "귀여운 캐릭터로 변신" },
] as const;

// Recommendations are limited to ready-to-use designs.
export const MODES = [
  ...STANDARD_MODES,
  { id: SELF_FRAME_ID, theme: "self", title: "셀프 프레임", description: "모두가 만든 프레임 고르기" },
] as const;

export function modeFor(id: string) {
  const startId = id.startsWith("basic_") ? "basic_001" : id.startsWith("bh_bio") ? "bh_bio" : id;
  const mode = MODES.find(item => item.id === startId);
  if (!mode) throw new Error("Unknown frame ID");
  return mode;
}

export function isAiFrame(id: string) {
  return id === FOREST_ID || id === CHIIKAWA_FRAME_ID;
}

// Only frames with an actual option screen may return to it.
export function initialStep(id: string, skipQuantity = false): AppStep {
  const theme = modeFor(id).theme;
  if (theme === "basic" || theme === "bio") return "FRAME_CONFIRM";
  if (theme === "chiikawa") return "CHIIKAWA_STYLE_SELECT";
  if (theme === "self") return "SELF_LOOKUP";
  if (!skipQuantity) return "QUANTITY";
  return isAiFrame(id) ? "AC_CAMERA_GUIDE" : "CAMERA_GUIDE";
}

export function previousFromQuantity(id: string): AppStep {
  const step = initialStep(id);
  return step === "QUANTITY" ? "MAIN" : step;
}
