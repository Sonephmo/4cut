import type { Shot } from "./types";

// Two complete passes over the same four windows, in print order.
export const SELF_SLOT_COUNT = 4;
export const SELF_SHOT_TOTAL = 2 * SELF_SLOT_COUNT;
export const selfSlot = (shotIndex:number) => shotIndex % SELF_SLOT_COUNT;

export function chooseSelfShot(shots: Shot[], index: number): Shot[] {
  const choice = shots[index];
  if (!choice?.captured || !choice.previewUrl || choice.selectedOrder !== null) return shots;
  const order = selfSlot(index) + 1;
  return shots.map(shot => {
    if (shot.index === index) return { ...shot, selectedOrder: order };
    if (shot.selectedOrder === order) return { ...shot, selectedOrder: null };
    return shot;
  });
}
