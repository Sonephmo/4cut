import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { renderToStaticMarkup } from "react-dom/server";

const { outputFiles } = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export * from "./src/shared/selfShots";
    export { FramePreview, SelfSlotOverlay } from "./src/FramePreview";
    export { PhotoSelection } from "./src/PhotoStudio";
  ` },
  bundle: true, write: false, format: "esm", jsx: "automatic",
  loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' },
});
const { SELF_SHOT_TOTAL, chooseSelfShot, selfSlot, FramePreview, SelfSlotOverlay, PhotoSelection } =
  await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));

const frame = { frameId: "self_frame", selfFrameUrl: "blob:overlay" };
const shots = Array.from({ length: SELF_SHOT_TOTAL }, (_, index) => ({
  index, captured: true, selectedOrder: null, previewUrl: "blob:shot-" + index,
}));
const chosen = list => list.filter(s => s.selectedOrder !== null).sort((a,b) => a.selectedOrder - b.selectedOrder);
const crops = ["10 9 129 140", "148 9 129 140", "10 158 129 139", "148 158 129 139"];

test("the live overlay shows one print window at a time, twice in print order", () => {
  assert.equal(shots.length, 8);
  const views = shots.map(({index}) => {
    const svg = renderToStaticMarkup(SelfSlotOverlay({ src: frame.selfFrameUrl, index: selfSlot(index) }));
    assert.match(svg, /href="blob:overlay" width="287" height="432"/);
    return svg.match(/viewBox="([^"]+)"/)[1];
  });
  assert.deepEqual(views, [...crops, ...crops]);
});

test("choosing a late window first leaves the earlier photo windows empty", () => {
  const selectedShots = chosen(chooseSelfShot(shots, 7));
  const preview = renderToStaticMarkup(FramePreview({ ...frame, selectedShots }));
  assert.match(preview, /href="blob:shot-7" x="148" y="158" width="129" height="139"/);
  assert.equal(preview.match(/<text /g).length, 3);
  assert.deepEqual(chosen(shots), []);
  assert.equal(chooseSelfShot(shots, 8), shots);
  const incomplete = shots.map(s => ({ ...s, captured: false }));
  assert.equal(chooseSelfShot(incomplete, 0), incomplete);
});

test("each window remains replaceable after four selections and prints in window order", () => {
  const full = [7,2,5,0].reduce(chooseSelfShot, shots);
  assert.deepEqual(chosen(full).map(s => s.index), [0,5,2,7]);
  const replaced = chooseSelfShot(full, 1);
  assert.deepEqual(chosen(replaced).map(s => s.index), [0,1,2,7]);
  assert.equal(chooseSelfShot(replaced, 1), replaced);
  const screen = renderToStaticMarkup(PhotoSelection({ ...frame, shots: full, selectedShots: chosen(full) }));
  assert.deepEqual([...screen.matchAll(/src="blob:shot-(\d)"/g)].map(m=>Number(m[1])), [0,4,1,5,2,6,3,7]);
  assert.equal(screen.match(/aria-pressed="true"/g).length, 4);
  assert.doesNotMatch(screen, /disabled/);
  assert.deepEqual([...screen.matchAll(/class="self-slot-overlay"[^>]*viewBox="([^"]+)"/g)].map(m=>m[1]),
    crops.flatMap(crop => [crop,crop]));
});

test("standard and AI frames do not use self-frame pairs or overlays", () => {
  for (const [frameId,count] of [["basic_black",6],["designed_001",6],["bh_bio_black",6],["chiikawa",3],["ac_동숲",3]]) {
    const html = renderToStaticMarkup(PhotoSelection({ ...frame, frameId, shots: shots.slice(0,count), selectedShots: [] }));
    assert.equal(html.match(/<button /g).length,count);
    assert.doesNotMatch(html,/studio-pair|self-slot-overlay|blob:overlay/);
  }
});
