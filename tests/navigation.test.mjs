import { createHash } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { renderToStaticMarkup } from "react-dom/server";
import { readdir, readFile } from "node:fs/promises";

// Exercise the production TypeScript rules without starting a camera or a web server.
const { outputFiles } = await build({
  entryPoints: ["src/shared/flow.ts"], bundle: true, write: false, format: "esm",
});
const flow = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));

test("the self frame is selectable but recommendations only include ready-made frames", () => {
  const standard = ["haesol", "basic", "bio", "forest", "chiikawa"];
  assert.deepEqual(flow.STANDARD_MODES.map(mode => mode.theme), standard);
  assert.deepEqual(flow.MODES.map(mode => mode.theme), [...standard, "self"]);
  for (const retired of ["designed_ai", "designed_경영", "pocheon_1", "homecoming_1"])
    assert.throws(() => flow.initialStep(retired));
});

test("the public booth skips print quantity and keeps frame-specific back navigation", () => {
  assert.equal(flow.initialStep(flow.HAESOL_ID, true), "CAMERA_GUIDE");
  assert.equal(flow.previousFromQuantity(flow.HAESOL_ID), "MAIN");
  assert.equal(flow.initialStep(flow.FOREST_ID, true), "AC_CAMERA_GUIDE");
  assert.equal(flow.previousFromQuantity(flow.FOREST_ID), "MAIN");
  assert.equal(flow.initialStep("chiikawa", true), "CHIIKAWA_STYLE_SELECT");
  assert.equal(flow.previousFromQuantity("chiikawa"), "CHIIKAWA_STYLE_SELECT");
  assert.equal(flow.initialStep(flow.SELF_FRAME_ID, true), "SELF_LOOKUP");
  assert.equal(flow.previousFromQuantity(flow.SELF_FRAME_ID), "SELF_LOOKUP");
  for (const id of ["bh_bio", "basic_001"]) {
    assert.equal(flow.initialStep(id, true), "FRAME_CONFIRM");
    assert.equal(flow.previousFromQuantity(id), "FRAME_CONFIRM");
  }
});

test("the self frame always starts and returns to lookup, outside the AI and sticker flows", () => {
  assert.equal(flow.SELF_FRAME_ID, "self_frame");
  assert.equal(flow.modeFor("self_frame").title, "셀프 프레임");
  assert.equal(flow.initialStep("self_frame"), "SELF_LOOKUP");
  assert.equal(flow.previousFromQuantity("self_frame"), "SELF_LOOKUP");
  assert.equal(flow.isAiFrame("self_frame"), false);
  assert.notEqual(flow.SELF_FRAME_ID, flow.HAESOL_ID);
});

test("Haesol and Forest go directly to quantity and back to home", () => {
  for (const id of ["designed_001", "ac_동숲"]) {
    assert.equal(flow.initialStep(id), "QUANTITY");
    assert.equal(flow.previousFromQuantity(id), "MAIN");
  }
});

test("back from quantity returns to the active color or character picker", () => {
  for (const id of ["basic_black", "basic_white", "bh_bio_black", "bh_bio_pink"])
    assert.equal(flow.previousFromQuantity(id), "FRAME_CONFIRM");
  assert.equal(flow.previousFromQuantity("chiikawa"), "CHIIKAWA_STYLE_SELECT");
});

test("runtime assets contain all stickers and no retired categories", async () => {
  const root = "public/design-assets";
  const files = await readdir(root);
  for (const name of ["pocheon", "homecoming", "designed-frame", "frame-icons"])
    assert.equal(files.includes(name), false);
  const manifest = JSON.parse(await readFile("design/optimized-haesol/manifest.json", "utf8"));
  assert.equal(manifest.length, 35);
  assert.deepEqual((await readdir(root + "/haesol")).sort(), manifest.map(i => i.file).sort());
});

test("menu examples do not fill any real or empty photo slots", async () => {
  const { outputFiles } = await build({
    entryPoints: ["src/FramePreview.tsx"], bundle: true, write: false, format: "esm",
    jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
  });
  const { FramePreview } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
  for (const frameId of ["basic_black", "basic_white", "bh_bio_pink", "bh_bio_black"]) {
    const markup = props => renderToStaticMarkup(FramePreview({ frameId, ...props }));
    const example = markup({ sampleSheet: "/studio-sample.png" });
    assert.equal(example.match(/studio-sample.png/g)?.length, 4);
    assert.doesNotMatch(markup({}), /studio-sample/);
    const selected = markup({ selectedShots: [{ previewUrl: "blob:my-shot" }] });
    assert.match(selected, /blob:my-shot/);
    assert.doesNotMatch(selected, /studio-sample/);
    assert.doesNotMatch(markup({ selfFrameUrl: "blob:custom" }), /blob:custom/);
  }
});

test("a loaded self frame overlays the same four slots in quantity and selection", async () => {
  const { outputFiles } = await build({
    entryPoints: ["src/FramePreview.tsx"], bundle: true, write: false, format: "esm",
    jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
  });
  const { FramePreview } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
  const frame = { frameId: flow.SELF_FRAME_ID, selfFrameUrl: "blob:custom" };
  const preview = selectedShots => renderToStaticMarkup(FramePreview({ ...frame, selectedShots }));
  const empty = preview([]);
  assert.match(empty, /viewBox="0 0 287 432"/);
  assert.match(empty, /href="blob:custom"/);
  assert.equal(empty.match(/<text /g)?.length, 4);
  const photos = preview([6, 2, 4, 1].map(number => ({ previewUrl: "blob:photo-" + number })));
  assert.match(photos, /photo-6.*photo-2.*photo-4.*photo-1.*blob:custom/s);
  assert.doesNotMatch(photos, /-sample\.png|<text |해솔네컷/);
});

test("self prints draw four real photos then the full-size overlay, never a fallback design", async t => {
  const { outputFiles } = await build({
    entryPoints: ["src/lib/composeCanvas.ts"], bundle: true, write: false, format: "esm",
  });
  const { composeSelfPrint } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
  const drawn = [];
  const canvas = {
    getContext() {
      return {
        canvas, fillRect() {}, scale(x, y) { assert.deepEqual([x, y], [4, 4]); },
        drawImage(image, ...coords) { drawn.push([image.src, ...coords.slice(-4)]); },
      };
    },
    toBlob(done, type) { done(new Blob(["test"], { type })); },
  };
  globalThis.document = { createElement: () => canvas };
  globalThis.Image = class {
    naturalWidth = 1148;
    naturalHeight = 1728;
    set src(value) {
      this.source = value;
      if (value === "blob:wrong-size") this.naturalWidth = 500;
      this.onload();
    }
    get src() { return this.source; }
  };
  t.after(() => { delete globalThis.document; delete globalThis.Image; });
  const photos = ["six", "two", "four", "one"];
  await assert.rejects(composeSelfPrint(photos, null), /SELF_FRAME_INVALID/);
  await assert.rejects(composeSelfPrint(photos, "blob:wrong-size"), /SELF_FRAME_INVALID/);
  await assert.rejects(composeSelfPrint(photos.slice(1), "blob:custom"), /SELECTED_PATHS_MUST_BE_4/);
  assert.equal((await composeSelfPrint(photos, "blob:custom")).type, "image/png");
  assert.deepEqual([canvas.width, canvas.height], [1148, 1728]);
  assert.deepEqual(drawn, [
    ["six", 10, 9, 129, 140], ["two", 148, 9, 129, 140],
    ["four", 10, 158, 129, 139], ["one", 148, 158, 129, 139],
    ["blob:custom", 0, 0, 287, 432],
  ]);
});

async function renderScreen(entry, component, props = {}) {
  const { outputFiles } = await build({
    entryPoints: [entry], bundle: true, write: false, format: "esm",
    jsx: "automatic", loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"production"', "import.meta.env.MODE": '"production"' },
    plugins: [{
      name: "shared-react",
      setup(builder) {
        builder.onResolve({ filter: /^react(-dom)?(\/.*)?$/ }, ({ path }) =>
          ({ path: import.meta.resolve(path), external: true }));
      },
    }],
  });
  const screen = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
  const { createElement } = await import("react");
  return renderToStaticMarkup(createElement(screen[component], props));
}

test("the main pair leads five standard cards and one selectable self frame", async () => {
  const html = await renderScreen("src/Home.tsx", "Home", { onSelect() {} });
  const cards = html.match(/<button class="showcase frame-.*?<\/button>/gs);
  assert.equal(cards.length, 6);
  assert.match(cards[0], /frame-bio/);
  for (const card of cards.filter(card => !card.includes("frame-self"))) assert.match(card, /class="sample-print"/);
  const portraits = new Set();
  for (const theme of ["bio", "haesol", "basic"]) {
    const card = cards.find(item => item.includes("frame-" + theme));
    const photos = new Set(card.match(/\/design-assets\/[a-z]+-sample\.png/g));
    assert.equal(photos.size, 1, theme + " must keep one cast across colors");
    const [path] = photos;
    portraits.add(createHash("sha256").update(await readFile("public" + path)).digest("hex"));
  }
  assert.equal(portraits.size, 3, "each four-cut theme needs different portraits");
  assert.match(cards[5], /frame-self.*aria-label="셀프 프레임".*SELF FRAME.*self-print-art/s);
  assert.doesNotMatch(html, /차의월드|COMING SOON|chaworld|이용 방법|\/api\/print-samples/);
});

test("the public board is reachable from the studio and searches by name", async () => {
  const landing = await renderScreen("src/self/Landing.tsx", "Landing", { onStart() {} });
  assert.match(landing, /href="\/self\/board"/);
  const board = await renderScreen("src/self/SelfLookup.tsx", "SelfLookup", { onBack() {} });
  assert.match(board, /type="search"[^>]*이름으로 검색/);
  assert.match(board, /href="\/self\/" target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(board, /6자리|인증번호|inputMode="numeric"|\/self\/admin/);
});

test("bulk deletion starts with an empty password field and a closed confirmation dialog", async () => {
  const admin = await renderScreen("src/self/Admin.tsx", "Admin");
  assert.match(admin, /<input type="password"[^>]*required/);
  assert.doesNotMatch(admin, /<input[^>]*value=|<dialog[^>]* open/);
  assert.match(admin, /<dialog[^>]*role="alertdialog".*취소.*모두 영구 삭제.*<\/dialog>/s);
});
